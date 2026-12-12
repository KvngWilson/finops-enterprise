import {id, fail} from '../domain.js';
const levels=['Low','Medium','High','Critical'];
export function createRiskAlerts(db) {
  const assessments=db.collection('risk_assessments'), alerts=db.collection('risk_alert_acknowledgements');
  async function analytics() {
    const cutoff = new Date(Date.now()-29*86400000).toISOString().slice(0,10);
    const rows=await assessments.aggregate([
      {$match:{assessedAt:{$gte:cutoff}}},
      {$facet:{heatmap:[{$group:{_id:{day:{$substrBytes:['$assessedAt',0,10]},level:'$riskLevel'},count:{$sum:1}}},{$sort:{'_id.day':1}}],factors:[{$unwind:'$triggeredRules'},{$group:{_id:'$triggeredRules.ruleId',count:{$sum:1}}},{$sort:{count:-1,_id:1}},{$limit:20}]}},
    ]).toArray();
    const {heatmap=[],factors=[]}=rows[0]??{};
    const days=Array.from({length:30},(_,i)=>new Date(Date.parse(cutoff)+i*86400000).toISOString().slice(0,10));
    return {days:days.map(day=>({day,counts:Object.fromEntries(levels.map(level=>[level,heatmap.find(r=>r._id.day===day&&r._id.level===level)?.count??0]))})), factors:factors.map(r=>({ruleId:r._id,count:r.count}))};
  }
  async function recent() {
    return assessments.aggregate([
      {$match:{riskLevel:{$in:['High','Critical']}}},{$sort:{assessedAt:-1,assessmentId:1}},{$limit:50},
      {$lookup:{from:alerts.collectionName,localField:'assessmentId',foreignField:'_id',as:'ack'}},
      {$project:{_id:0,assessmentId:1,transactionId:1,riskLevel:1,riskScore:1,assessedAt:1,acknowledgedAt:{$arrayElemAt:['$ack.acknowledgedAt',0]}}},
    ]).toArray();
  }
  async function acknowledge(assessmentId,userId) {
    id(assessmentId);
    if(!await assessments.findOne({assessmentId,riskLevel:{$in:['High','Critical']}},{projection:{_id:1}})) fail(404,'NOT_FOUND','Risk alert not found');
    try {await alerts.updateOne({_id:assessmentId},{$setOnInsert:{acknowledgedAt:new Date().toISOString(),acknowledgedBy:userId}},{upsert:true});} catch(e){if(e.code!==11000)throw e;}
    const row=await alerts.findOne({_id:assessmentId});
    return {assessmentId,acknowledgedAt:row.acknowledgedAt};
  }
  return {analytics,recent,acknowledge};
}
