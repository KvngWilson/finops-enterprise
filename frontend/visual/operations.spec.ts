import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
const screenshotStyle = resolve("visual/screenshot.css");
const stamp = "2026-01-01T12:00:00.000Z";
const clients = [
  {clientId:"client-1",companyName:"Northstar Commercial Ltd",registrationNumber:"REG-101",industry:"Technology",country:"Canada",status:"Active",contactEmail:"contact@example.test",contactPhone:"555-0101",createdAt:stamp},
  {clientId:"client-2",companyName:"Maple Logistics Ltd",registrationNumber:"REG-102",industry:"Logistics",country:"Canada",status:"Inactive",contactEmail:"logistics@example.test",contactPhone:"555-0102",createdAt:stamp},
];
const accounts = [
  {accountId:"account-1",clientId:"client-1",clientName:clients[0].companyName,accountNumber:"AC-001",accountType:"Operating",currency:"CAD",balanceMinor:12500000,status:"Active",createdAt:stamp},
  {accountId:"account-2",clientId:"client-2",clientName:clients[1].companyName,accountNumber:"AC-002",accountType:"Savings",currency:"CAD",balanceMinor:2500000,status:"Active",createdAt:stamp},
];
const transactions = [
  {transactionId:"tx-1",referenceNumber:"TXN-001",sourceAccountNumber:"AC-001",destinationAccountNumber:"AC-002",sourceAccountId:"account-1",destinationAccountId:"account-2",transactionType:"Transfer",amountMinor:125000,currency:"CAD",status:"Completed",riskLevel:"Low",approvalStatus:"NotRequired",createdAt:stamp,processedAt:stamp,description:"Fixture transfer"},
];
const paged = (data:unknown[])=>({data,pagination:{page:1,pageSize:10,total:data.length,totalPages:1}});
const identity={id:"fixture",email:"operator@example.test",firstName:"Portfolio",lastName:"Operator",roles:["System Administrator"],permissions:["dashboard.read","clients.read","clients.create","accounts.read","accounts.create","transactions.read","risk.assessments.read","risk.policies.read","approvals.read","approvals.policies.manage","reports.overview","reports.financial"],linkedProviders:["local"]};
async function fixtures(page:Page){
  const unexpected:string[]=[];
  await page.route("**/api/**", async route=>{
    const url=new URL(route.request().url());
    const method=route.request().method();
    const responses:Record<string,unknown>={
      "/api/auth/me":{user:identity,csrfToken:"fixture-only"},
      "/api/v1/metadata":{data:{industries:["Technology","Logistics"],countries:["Canada"],clientStatuses:["Active","Inactive","Suspended"],accountTypes:["Operating","Savings","Investment"],accountStatuses:["Active","Frozen","Closed"],currencies:["CAD","USD"],transactionStatuses:["Pending","Processing","Completed","Rejected"],transactionTypes:["Transfer"]}},
      "/api/v1/dashboard/summary":{data:{totalClients:2,activeClients:1,totalAccounts:2,activeAccounts:2,totalTransactions:1,pendingTransactions:0,completedTransactions:1,rejectedTransactions:0,statusCounts:{Pending:0,Processing:0,Completed:1,Rejected:0},completedVolumeByCurrency:{CAD:125000},recentTransactions:transactions}},
      "/api/v1/risk-assessments":paged([{assessmentId:"risk-1",transactionId:"tx-1",riskLevel:"High",riskScore:60,approvalRequired:true,assessedAt:stamp}]),
      "/api/v1/risk/dashboard":{data:{totalAssessments:1,highAndCritical:1,pendingApprovals:1,byRiskLevel:{Low:0,Medium:0,High:1,Critical:0},dailyTrend:{"2026-01-01":1},approvalsByRiskLevel:{High:1}}},
      "/api/v1/risk/analytics":{data:{days:[{day:"2026-01-01",counts:{Low:0,Medium:1,High:3,Critical:0}}],factors:[{ruleId:"RISK-001",count:4}]}},
      "/api/v1/risk/alerts":{data:[{assessmentId:"risk-1",transactionId:"tx-1",riskLevel:"High",riskScore:60,assessedAt:stamp}]},
      "/api/v1/approval-workflows":paged([{workflowId:"workflow-1",transactionId:"tx-1",status:"Pending",currentStage:1,createdAt:stamp,dueAt:"2026-01-01T12:30:00.000Z",transaction:{referenceNumber:"TXN-001",riskLevel:"High",riskScore:60}}]),
      "/api/v1/approvals/dashboard":{data:{totalWorkflows:1,Pending:1,InReview:0,Approved:0,Rejected:0,Escalated:0,highRiskPending:1,overdue:1,averageCompletionMs:0}},
      "/api/v1/approvals/policies":{data:[{policyId:"P",policyKey:"policy-1",version:1,name:"Risk approval policy",status:"Active",routes:{Low:[],Medium:["OperationsReviewer"],High:["OperationsReviewer","SeniorReviewer"],Critical:["SeniorReviewer","ComplianceReviewer"]},slaMinutes:{Medium:1440,High:480,Critical:120}}]},
      "/api/reports/financial":{data:{type:"financial",summary:{total:1},trend:{"2026-01":1},distribution:{Completed:1},cashFlow:[{month:"2026-01",currency:"CAD",inflowsMinor:125000,outflowsMinor:100000,netCashFlowMinor:25000},{month:"2026-01",currency:"USD",inflowsMinor:50000,outflowsMinor:75000,netCashFlowMinor:-25000}],rows:transactions}},
      "/api/v1/clients":paged(clients),"/api/v1/accounts":paged(accounts),"/api/v1/transactions":paged(transactions),
    };
    if(method!=="GET" || !(url.pathname in responses)){unexpected.push(`${method} ${url.pathname}`);await route.fulfill({status:501,json:{error:{message:"Unexpected fixture request"}}});return;}
    await route.fulfill({json:responses[url.pathname]});
  });
  return unexpected;
}
async function assertResponsive(page:Page){
  // Tables may scroll inside their own container; the document must not scroll horizontally.
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
}
test("operations dashboard and directories",async({page})=>{
  const unexpected=await fixtures(page);
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Recent transactions"})).toBeVisible();
  await expect(page.getByRole("cell",{name:"TXN-001",exact:true})).toBeVisible();
  await assertResponsive(page);
  await expect(page).toHaveScreenshot("dashboard.png",{fullPage:true,stylePath:screenshotStyle});
  for(const [label,record] of [["Clients",clients[0].companyName],["Accounts",accounts[0].accountNumber],["Transactions",transactions[0].referenceNumber]]){
    await page.getByRole("button",{name:label,exact:true}).click();
    await expect(page.getByRole("cell",{name:record,exact:true})).toBeVisible();
    await page.getByLabel("Preview a record on this page").selectOption({label:record});
    await assertResponsive(page);
    await expect(page).toHaveScreenshot(`${label.toLowerCase()}-directory.png`,{fullPage:true,stylePath:screenshotStyle});
  }
  expect(unexpected).toEqual([]);
});
test("client wizard review",async({page})=>{
  const unexpected=await fixtures(page);
  await page.goto("/clients");
  await expect(page.getByRole("cell",{name:clients[0].companyName,exact:true})).toBeVisible();
  await page.getByRole("button",{name:/Create client/}).click();
  await expect(page.getByRole("heading",{name:"Register corporate client"})).toBeVisible();
  await page.getByLabel("Company",{exact:true}).fill("Example Corporation");
  await page.getByLabel("Registration",{exact:true}).fill("REG-DEMO");
  await page.getByRole("button",{name:"Next: Business details"}).click();
  await page.getByLabel("Industry",{exact:true}).selectOption("Technology");
  await page.getByLabel("Country",{exact:true}).selectOption("Canada");
  await page.getByRole("button",{name:"Next: Contacts"}).click();
  await page.getByLabel("Email",{exact:true}).fill("example@example.test");
  await page.getByLabel("Phone",{exact:true}).fill("555-0199");
  await page.getByRole("button",{name:"Next: Review & create"}).click();
  await expect(page.getByRole("region",{name:"Review submitted information"})).toBeVisible();
  await assertResponsive(page);
  await expect(page).toHaveScreenshot("client-review.png",{fullPage:true,stylePath:screenshotStyle});
  expect(unexpected).toEqual([]);
});

// Candidate visual baselines; compare with the design references before committing.
test("extension workspaces: analytics, SLA and cash flow",async({page})=>{
  const unexpected=await fixtures(page);
  await page.goto("/risk/assessments");
  await expect(page.getByRole("heading",{name:"Risk Assessments",exact:true})).toBeVisible();
  await page.getByText("Risk analytics and alerts",{exact:true}).click();
  await expect(page.getByRole("heading",{name:"Triggered risk rules (30 days)"})).toBeVisible();
  await expect(page.getByText("High (60)",{exact:true})).toBeVisible();
  await assertResponsive(page);
  await expect(page).toHaveScreenshot("risk-analytics-alerts.png",{fullPage:true,stylePath:screenshotStyle});
  await page.goto("/approvals/queue");
  await expect(page.getByRole("heading",{name:"Approval Queue and History",exact:true})).toBeVisible();
  await page.getByText("Approval Policy Directory and Routing Matrix",{exact:true}).click();
  await expect(page.getByText("Risk approval policy",{exact:true})).toBeVisible();
  await page.getByText("Approval policy administration",{exact:true}).click();
  await expect(page.getByRole("button",{name:"Create approval policy draft"})).toBeVisible();
  await assertResponsive(page);
  await expect(page).toHaveScreenshot("approval-policy-sla.png",{fullPage:true,stylePath:screenshotStyle});
  await page.goto("/reports/financial");
  await expect(page.getByRole("table",{name:"CAD monthly cash flow"})).toBeVisible();
  await expect(page.getByRole("table",{name:"USD monthly cash flow"})).toBeVisible();
  await assertResponsive(page);
  await expect(page).toHaveScreenshot("financial-cash-flow.png",{fullPage:true,stylePath:screenshotStyle});
  expect(unexpected).toEqual([]);
});
