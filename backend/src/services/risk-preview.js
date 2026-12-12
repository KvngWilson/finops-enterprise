import { randomUUID } from 'node:crypto';
import { fields, id, money, choice, metadata, str, fail } from '../domain.js';
import { stageList } from '../domain/risk-policy.js';
export function validatePreview(body) {
  fields(body,['sourceAccountId','destinationAccountId','amountMinor','currency','description']);
  const input={sourceAccountId:id(body.sourceAccountId),destinationAccountId:id(body.destinationAccountId),amountMinor:money(body.amountMinor,true),currency:choice(body.currency,'currency',metadata.currencies),description:str(body.description,'description',500)};
  if(input.sourceAccountId===input.destinationAccountId) fail(400,'INVALID_TRANSFER','Accounts must differ');
  return input;
}
export function createRiskPreview({accounts,clients,approvalPolicies,activeRiskPolicy,evaluateRisk}) {
  return async body=>{
    const input=validatePreview(body);
    const [source,destination]=await Promise.all([accounts.findOne({accountId:input.sourceAccountId}),accounts.findOne({accountId:input.destinationAccountId})]);
    if(!source||!destination) fail(404,'ACCOUNT_NOT_FOUND','Account not found');
    const [sc,dc,policy,approval]=await Promise.all([clients.findOne({clientId:source.clientId}),clients.findOne({clientId:destination.clientId}),activeRiskPolicy(input.currency),approvalPolicies.findOne({status:'Active'})]);
    if(!sc||!dc||!approval) fail(409,'PREVIEW_UNAVAILABLE','Required account or policy context unavailable');
    const assessment=await evaluateRisk({...input,transactionId:randomUUID()},source,destination,sc,dc,policy);
    return {advisory:true,assessedAt:assessment.assessedAt,policyId:assessment.policyId,policyVersion:assessment.policyVersion,riskScore:assessment.riskScore,riskLevel:assessment.riskLevel,approvalRequired:assessment.approvalRequired,requiredRoles:stageList(assessment.riskLevel,approval.routes).map(s=>s.requiredRole)};
  };
}
