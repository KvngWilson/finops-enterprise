import test from 'node:test';
import assert from 'node:assert/strict';
import {createRiskPreview,validatePreview} from '../src/services/risk-preview.js';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const input={sourceAccountId:a,destinationAccountId:b,amountMinor:100,currency:'CAD',description:'Test'};
test('risk preview rejects caller supplied risk and returns only advisory projection',async()=>{
  assert.throws(()=>validatePreview({...input,riskScore:0}));
  assert.throws(()=>validatePreview({...input,destinationAccountId:a}));
  const preview=createRiskPreview({accounts:{findOne:async()=>({clientId:a})},clients:{findOne:async()=>({})},approvalPolicies:{findOne:async()=>({})},activeRiskPolicy:async()=>({}),evaluateRisk:async()=>({riskScore:30,riskLevel:'Medium',approvalRequired:true,evaluatedInputs:{secret:123}})});
  const result=await preview(input);assert.equal(result.advisory,true);assert.deepEqual(result.requiredRoles,['OperationsReviewer']);assert.equal('evaluatedInputs' in result,false);
});
