import test from 'node:test';
import assert from 'node:assert/strict';
import {validateApprovalDraft,createApprovalPolicyService} from '../src/services/approval-policy-service.js';
import {APPROVAL_STAGES} from '../src/domain/risk-policy.js';
test('new versions do not accept custom routing or identity fields',async()=>{
 assert.throws(()=>validateApprovalDraft({name:'Policy',description:'Test',routes:{High:[]}}));
 let draft;const policies={find:()=>({sort:()=>({limit:()=>({next:async()=>({version:2})})})}),insertOne:async row=>{draft=row}};
 const svc=createApprovalPolicyService({collection:()=>policies});
 const result=await svc.create({name:'Policy',description:'Test'},'administrator');
 assert.equal(result.version,3);assert.equal(draft.status,'Draft');assert.deepEqual(draft.routes,APPROVAL_STAGES);assert.equal(draft.createdBy,'administrator');
});
