import test from "node:test";
import assert from "node:assert/strict";
import { serializeIntegrationLog as serialize } from "../src/serializers/integration-log.js";

const uuid = "550e8400-e29b-41d4-a716-446655440000";
const objectId = { _bsontype: "ObjectId" };

test("stored logs expose the public UUID and exclude persistence fields", () => {
  const row = Object.freeze({
    _id: objectId, transactionId: uuid,
    integrationId: "example", internalOnly: "excluded",
  });
  assert.deepEqual(serialize(row), { integrationId: "example", transactionId: uuid });
  assert.equal(row.transactionId, uuid);
});

test("projected and in-flight UUIDs remain visible", () => {
  assert.equal(serialize({transactionId: uuid}).transactionId, uuid);
  assert.equal(serialize({transactionUuid: uuid, transactionId: objectId}).transactionId, null);
});

test("unlinked logs and incomplete references never leak BSON identifiers", () => {
  for (const transactionId of [null, objectId]) {
    assert.deepEqual(serialize({transactionId}), {transactionId:null});
  }
});

test("history projections retain zero values without adding detail fields", () => {
  const row = { transactionId:null, httpStatus:null, responseTime:0, status:"Failed" };
  assert.deepEqual([row].map(serialize), [row]);
});

test("detail responses preserve sanitized metadata, timestamps and errors", () => {
  const row = {
    transactionId:uuid, operation:"SubmitTransaction", method:"POST",
    endpoint:"/api/transactions", externalReference:null, createdAt:new Date(),
    requestData:{currency:"CAD", amountMinor:500}, responseData:{},
    errorMessage:"Request timed out",
  };
  assert.deepEqual(serialize(row), row);
});
