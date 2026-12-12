import {fail} from './errors.js';
const levels=['Medium','High','Critical'];
export function validateSlaMinutes(value) {
  if(value===undefined)return undefined;
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==levels.length||levels.some(l=>!Number.isInteger(value[l])||value[l]<1||value[l]>10080)) fail(400,'INVALID_SLA','Provide Medium, High and Critical deadlines in minutes (1–10080)');
  return Object.fromEntries(levels.map(l=>[l,value[l]]));
}
export function workflowDeadline(policy,level,createdAt) {
  const minutes=validateSlaMinutes(policy.slaMinutes)?.[level];
  return minutes?{slaMinutes:minutes,dueAt:new Date(Date.parse(createdAt)+minutes*60000).toISOString()}:{};
}
export const overdueFilter = (now=new Date().toISOString()) => ({status:{$in:['Pending','InReview','Escalated']},dueAt:{$type:'string',$lt:now}});
