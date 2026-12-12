import {randomUUID} from 'node:crypto';
import {fields,str,fail} from '../domain.js';
import {validateSlaMinutes} from "../domain/approval-sla.js";
import {APPROVAL_STAGES,stageList} from '../domain/risk-policy.js';
export function validateApprovalDraft(body) {
  fields(body,['name','description','slaMinutes']);
  const slaMinutes=validateSlaMinutes(body.slaMinutes);
  return {name:str(body.name,'name',120),description:str(body.description,'description',500),...(slaMinutes?{slaMinutes}:{})};
}
export function createApprovalPolicyService(db) {
  const policies=db.collection('approval_policies'),locks=db.collection('approval_policy_locks');
  const family='APPROVAL-POLICY-DEFAULT';
  async function create(body,actorId) {
    const input=validateApprovalDraft(body);
    const previous=await policies.find({policyId:family}).sort({version:-1}).limit(1).next();
    const stamp=new Date().toISOString();
    const draft={policyId:family,version:(previous?.version??0)+1,policyKey:randomUUID(),...input,routes:APPROVAL_STAGES,status:'Draft',createdAt:stamp,updatedAt:stamp,createdBy:actorId};
    try {await policies.insertOne(draft);}catch(e){if(e.code===11000)fail(409,'POLICY_CONFLICT','A draft was created concurrently; retry');throw e;}
    const {_id,...result}=draft;return result;
  }
  async function activate(key,actorId) {
    const session=db.client.startSession();
    try {return await session.withTransaction(async()=>{
      const lock=await locks.updateOne({_id:'activation'},{$inc:{revision:1}},{session});
      if(lock.matchedCount!==1)fail(503,'POLICY_LOCK_UNAVAILABLE','Policy initialization required');
      const draft=await policies.findOne({policyKey:key,status:'Draft'},{session});
      if(!draft)fail(409,'POLICY_CONFLICT','Only a draft can be activated');
      validateSlaMinutes(draft.slaMinutes);
      for(const level of Object.keys(APPROVAL_STAGES)) stageList(level,draft.routes);
      const stamp=new Date().toISOString();
      await policies.updateMany({status:'Active'},{$set:{status:'Superseded',updatedAt:stamp,effectiveTo:stamp}},{session});
      const result=await policies.findOneAndUpdate({_id:draft._id,status:'Draft'},{$set:{status:'Active',activatedBy:actorId,effectiveFrom:stamp,updatedAt:stamp}},{session,returnDocument:'after',projection:{_id:0}});
      if(!result)fail(409,'POLICY_CONFLICT','Draft changed concurrently');
      return result;
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},readPreference:'primary'});}finally{await session.endSession();}
  }
  return {create,activate};
}
