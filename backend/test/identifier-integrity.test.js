import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { ObjectId } from "mongodb";
import { randomUUID } from "node:crypto";
import { newUserIdentity } from "../src/models/user-identity.js";
import { isUuid, requireRef } from "../src/domain/identifiers.js";
import { configSchema, logSchema } from "../src/models/integration.js";

test("user identities expose UUIDs and reject database keys", () => {
  assert.ok(isUuid(newUserIdentity().userId));
  assert.throws(() => newUserIdentity(new ObjectId().toHexString()));
  assert.throws(() => requireRef({ _bsontype: "ObjectId", toHexString() {} }));
});

test("integration references accept real ObjectIds or null and reject implicit string casts", async () => {
  const ref = new ObjectId();
  for (const [schema, key] of [[configSchema, "updatedBy"], [logSchema, "transactionId"]]) {
    const field = schema.path(key);
    assert.equal(field.cast(ref), ref);
    assert.equal(field.cast(null), null);
    for (const value of [randomUUID(), ref.toHexString(), 1, []])
      assert.throws(() => field.cast(value));
  }
  const Log = mongoose.model("IntegrityLog", logSchema);
  const data = { integrationId: randomUUID(), operation: "health", status: "Success", createdAt: new Date() };
  await new Log(data).validate();
  await assert.rejects(new Log({ ...data, integrationId: "invalid" }).validate(), /integrationId/);
  assert.throws(() => new Log({ ...data, extraField: true }), /extraField/);
});
