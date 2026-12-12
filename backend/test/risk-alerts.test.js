import test from 'node:test';
import assert from 'node:assert/strict';
import {createRiskAlerts} from '../src/services/risk-alerts.js';
test('alerts are bounded and only high/critical assessments can be acknowledged',async()=>{
 const a='00000000-0000-4000-8000-000000000001'; let pipeline,update;
 const service=createRiskAlerts({collection:n=>n==='risk_assessments'?{aggregate:p=>{pipeline=p;return{toArray:async()=>[]}},findOne:async q=>q.assessmentId===a?{}:null}:{collectionName:n,updateOne:async(...args)=>{update=args},findOne:async()=>({acknowledgedAt:'now'})}});
 assert.equal((await service.analytics()).days.length,30);await service.recent();assert.equal(pipeline[2].$limit,50);
 await assert.rejects(()=>service.acknowledge('00000000-0000-4000-8000-000000000002','user'));
 assert.equal((await service.acknowledge(a,'user')).acknowledgedAt,'now');assert.equal(update[1].$setOnInsert.acknowledgedBy,'user');
});
