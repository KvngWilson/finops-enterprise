import { randomUUID } from "node:crypto";
import { isUuid, uuidPattern } from "../domain/identifiers.js";

export function newUserIdentity(userId = randomUUID()) {
  if (!isUuid(userId)) throw Error("Invalid user UUID");
  return { userId }; // The driver supplies _id on insert or upsert.
}

export async function prepareUsers(users) {
  if (await users.findOne({ $or:[
    { $expr: { $ne: [{ $type: "$_id" }, "objectId"] } },
    { $expr: { $ne: [{ $type: "$userId" }, "string"] } },
    { userId: { $not: uuidPattern } },
  ] }, {projection:{_id:1}})) throw Error("Invalid user identity. Select a fresh development database.");
  await users.createIndex({userId:1}, {unique:true});
}
