import { ObjectId } from "mongodb";

export const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const isUuid = value => typeof value === "string" && uuidPattern.test(value);

export function requireRef(value) {
  if (!(value instanceof ObjectId))
    throw new Error("Expected an internal ObjectId");
  return value;
}
