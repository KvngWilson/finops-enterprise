import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { useState } from "react";
import { EntityForm } from "../app/operations/EntityForm";
import { ApprovalPolicyDirectory } from "../app/approval-policy-directory";
import SecurityWorkspace from "../app/security";
import { Steps, MetricStrip } from "../app/workspace";
import type { Entity, RecordData } from "../app/operations/model";
import type { Identity } from "../app/auth/client";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const noop = () => {};
const fieldGroups: Record<Entity, string[]> = {
  clients: ["companyName", "registrationNumber", "industry", "country", "contactEmail", "contactPhone"],
  accounts: ["clientId", "accountType", "currency", "balanceMinor"],
  transactions: ["sourceAccountId", "destinationAccountId", "currency", "amountMinor", "description"],
};
function Harness({ entity, submit, transferErrors = {} }: {entity:Entity; submit:(draft:RecordData)=>void;transferErrors?:Record<string,string>}) {
  const [form,setForm]=useState<RecordData>({currency:"CAD",accountType:"Operating",balanceMinor:"0"});
  return <EntityForm entity={entity} mode="create" section={entity} submit={()=>submit(form)} formKeys={fieldGroups[entity]} transferErrors={transferErrors} form={form} transferAccounts={[]} setForm={setForm} clientChoices={[]} options={{industry:["Technology"],country:["Canada"],accountType:["Operating"],currency:["CAD","USD"]}} navigate={noop} busy={false}/>;
}
const fill=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
const admin:Identity={id:"admin",email:"admin@example.test",firstName:"Test",lastName:"Admin",roles:["System Administrator"],permissions:["users.read","users.create","roles.read"],linkedProviders:["local"]};
const json=(body:unknown)=>new Response(JSON.stringify(body),{status:200,headers:{"Content-Type":"application/json"}});

describe("Mockup-aligned workflows",()=>{
  it("shows zero as a real metric and identifies the current workflow stage",()=>{
    render(<><MetricStrip label="Summary" items={[{label:"Records",value:0}]}/><Steps labels={["Information","Review"]} current={1}/></>);
    expect(screen.getByText("0")).toBeTruthy();
    expect(screen.getByText("Review").getAttribute("aria-current")).toBe("step");
  });
  it("validates client stages and preserves values when navigating back",()=>{
    const submit=vi.fn();render(<Harness entity="clients" submit={submit}/>);
    click("Next: Business details");
    expect(screen.getByLabelText("Company")).toBeTruthy();
    fill("Company","Northstar Ltd");fill("Registration","REG-100");click("Next: Business details");
    fill("Industry","Technology");fill("Country","Canada");click("Next: Contacts");
    fill("Email","contact@example.test");fill("Phone","555-0100");click("Next: Review & create");
    expect(submit).not.toHaveBeenCalled();
    expect(within(screen.getByRole("region",{name:"Review submitted information"})).getByText("Northstar Ltd")).toBeTruthy();
    click("Back");expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("contact@example.test");
    click("Next: Review & create");click("Register client");
    expect(submit).toHaveBeenCalledOnce();expect(submit.mock.calls[0][0]).toMatchObject({companyName:"Northstar Ltd",contactEmail:"contact@example.test"});
  });
  it("requires account review before submitting the unchanged account command",()=>{
    const submit=vi.fn();render(<Harness entity="accounts" submit={submit}/>);
    fill("Client ID","client-1");click("Next: Account details");fill("Balance","125.50");click("Next: Review & create");
    expect(submit).not.toHaveBeenCalled();click("Register account");
    expect(submit.mock.calls[0][0]).toMatchObject({clientId:"client-1",currency:"CAD",balanceMinor:"125.50"});
  });
  it("keeps risk determination server-side and requires an explicit transfer submission",()=>{
    const submit=vi.fn();render(<Harness entity="transactions" submit={submit}/>);
    fill("Source account", "source");fill("Destination account","destination");fill("Amount","50.00");fill("Description","Test transfer");
    click("Next: Risk & approval");expect(screen.getByText(/No risk score or processing eligibility/)).toBeTruthy();
    expect(submit).not.toHaveBeenCalled();click("Next: Review & submit");click("Create transfer");
    expect(submit.mock.calls[0][0]).toMatchObject({sourceAccountId:"source",destinationAccountId:"destination",amountMinor:"50.00"});
  });
  it("does not advance a transfer with validation errors",()=>{
    render(<Harness entity="transactions" submit={vi.fn()} transferErrors={{amountMinor:"Invalid amount"}}/>);
    expect((screen.getByRole("button",{name:"Next: Risk & approval"}) as HTMLButtonElement).disabled).toBe(true);
  });
  it("switches persisted approval policy versions without offering unsupported editing",()=>{
    render(<ApprovalPolicyDirectory policies={[
      {policyId:"P",version:1,name:"Current policy",status:"Active",routes:{Medium:["OperationsReviewer"]}},
      {policyId:"P",version:2,name:"Draft policy",status:"Draft",routes:{Medium:["SeniorReviewer"]}},
    ]}/>);
    fireEvent.click(screen.getByText("Approval Policy Directory and Routing Matrix"));
    clickPolicy("Draft policy");
    expect(within(screen.getByRole("region",{name:"Selected routing policy"})).getByText("Senior Reviewer")).toBeTruthy();
    expect(screen.queryByRole("button",{name:/activate|save|create/i})).toBeNull();
  });
  it("reviews an invited user without exposing a password and submits once",async()=>{
    const fetcher=vi.fn(async (input:RequestInfo|URL, init?:RequestInit)=>{
      if(String(input)==="/api/roles")return json({data:[{name:"Manager"}]});
      if(String(input)==="/api/users" && init?.method==="POST")return json({});
      return json({data:[]});
    });
    vi.stubGlobal("fetch",fetcher);
    render(<SecurityWorkspace user={admin} initialTab="users"/>);
    await waitFor(()=>expect(fetcher.mock.calls.some(([url])=>url==="/api/roles")).toBe(true));
    fill("First name","Taylor");fill("Last name","Morgan");fill("Email","taylor@example.test");click("Next");
    fireEvent.click(screen.getByRole("checkbox",{name:"Manager"}));click("Next");
    fill("Initial password (blank to invite)","TemporaryPassword123!");click("Next");
    expect(screen.queryByText("TemporaryPassword123!")).toBeNull();
    click("Back");fill("Initial password (blank to invite)","");click("Next");
    expect(within(screen.getByRole("region",{name:"Review new user"})).getByText("Invitation",{exact:true})).toBeTruthy();
    expect(fetcher.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(0);
    click("Create user");await waitFor(()=>expect(fetcher.mock.calls.filter(([,init])=>init?.method==="POST")).toHaveLength(1));
    const [,init]=fetcher.mock.calls.find(([,init])=>init?.method==="POST")!;
    expect(JSON.parse(String(init?.body))).toMatchObject({email:"taylor@example.test",roles:["Manager"]});
  });
});
function clickPolicy(name:string){fireEvent.click(within(screen.getByRole("row",{name:new RegExp(name)})).getByRole("button",{name:"View policy"}));}
