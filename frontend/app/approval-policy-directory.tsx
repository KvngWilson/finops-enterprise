"use client";
import { useState } from "react";
import { Status, human } from "./ui";
import { WorkspaceSummary } from "./workspace";
export type ApprovalPolicy = {policyId:string;policyKey?:string;description?:string;slaMinutes?:Record<string,number>;version:number;name:string;status:string;routes:Record<string,string[]>;createdAt?:string;updatedAt?:string};
export function ApprovalPolicyDirectory({policies}:{policies:ApprovalPolicy[]}) {
  const [selected,setSelected]=useState("");
  const key=(p:ApprovalPolicy)=>`${p.policyId}:${p.version}`;
  const policy=policies.find(p=>key(p)===selected) || policies.find(p=>p.status==="Active") || policies[0];
  return <details className="panel ux-policy-directory"><summary>Approval Policy Directory and Routing Matrix</summary><div className="ui-detail-grid"><section><h3>Policy versions</h3><div className="tablewrap"><table><thead><tr><th>Policy</th><th>Version</th><th>Status</th><th>Action</th></tr></thead><tbody>{policies.map(p=><tr key={key(p)}><td>{p.name}</td><td>{p.version}</td><td><Status value={p.status}/></td><td><button className="secondary" aria-current={policy && key(policy)===key(p)?"true":undefined} onClick={()=>setSelected(key(p))}>View policy</button></td></tr>)}</tbody></table>{!policies.length && <p>No policies returned.</p>}</div></section><WorkspaceSummary title="Selected routing policy">{policy ? <><strong>{policy.name} · v{policy.version}</strong><p><Status value={policy.status}/></p><table><thead><tr><th>Risk level</th><th>Required reviewer stages</th><th>SLA (minutes)</th></tr></thead><tbody>{Object.entries(policy.routes || {}).map(([level,roles])=><tr key={level}><td><Status value={level}/></td><td>{roles.length?roles.map(human).join(" → "):"No approval required"}</td><td>{policy.slaMinutes?.[level]??"Not configured"}</td></tr>)}</tbody></table></>:<p>Select a policy.</p>}<p>Mandatory reviewer stages are enforced by the server. Policy versions may be administered separately.</p></WorkspaceSummary></div></details>;
}
