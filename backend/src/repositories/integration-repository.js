import { db } from "../db.js";
const logs = db.collection("integrationLogs");

// Project only the business identifier from each linked record.
function resolve(field, from, key) {
  return [
    { $lookup: {from, localField: field, foreignField: "_id", as: "linked",
      pipeline: [{$project:{_id:0,[key]:1}}]} },
    { $set: { [field]: {$ifNull:[{$first:"$linked."+key}, null]} } },
    { $unset: "linked" }
  ];
}

export async function publicConfiguration() {
  return db.collection("integrationConfigurations").aggregate([
    {$match:{_id:"external"}}, ...resolve("updatedBy","users","userId")
  ]).next();
}

export function logRows(filter, tail = []) {
  return logs.aggregate([
    {$match:filter}, ...resolve("transactionId","transactions","transactionId"), ...tail
  ]);
}

export async function history(filter, search, page, pageSize) {
  const result = await logRows(filter, [
    ...(search ? [{$match:{$or:["integrationId","transactionId","externalReference","operation"]
      .map(key => ({[key]:search}))}}] : []),
    {$project:{_id:0, requestData:0, responseData:0}},
    {$facet:{
      total:[{$count:"n"}],
      data:[{$sort:{createdAt:-1,integrationId:1}},{$skip:(page-1)*pageSize},{$limit:pageSize}]
    }}
  ]).next();
  return {data:result.data, total:result.total[0]?.n ?? 0};
}
