import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { isUuid } from "../src/domain/identifiers.js";

test("isolated development bootstrap seeds once and resolves direct links", {
  skip: process.env.RUN_INTEGRATION !== "1",
}, async () => {
  const name = "finops_fresh_" + randomUUID().replaceAll("-", "");
  process.env.MONGODB_DATABASE = name;
  process.env.BOOTSTRAP_ADMIN_EMAIL = "fresh@example.test";
  process.env.BOOTSTRAP_ADMIN_PASSWORD = "Dev!" + randomUUID();
  const { db, client, connect } = await import("../src/db.js");
  assert.equal(db.databaseName, name);
  const seed = () => promisify(execFile)(process.execPath, [
    fileURLToPath(new URL("../src/migrate.js", import.meta.url)),
  ], { timeout: 90000 });
  await client.connect();
  try {
    await seed();
    await seed();
    await connect();
    const marker = await db.collection("migrations").findOne({ _id: "initial-ledger-v1" });
    const counts = await Promise.all(["clients", "accounts", "transactions"].map(
      key => db.collection(key).countDocuments(),
    ));
    assert.deepEqual(counts, marker.counts);
    assert.ok(counts.every(count => count > 0));
    const { initializeSecurity } = await import("../src/security/index.js");
    const { initializeIntegration } = await import("../src/services/integration.js");
    await initializeSecurity();
    await initializeIntegration();
    const user = await db.collection("users").findOne({ email: process.env.BOOTSTRAP_ADMIN_EMAIL });
    const tx = await db.collection("transactions").findOne({});
    for (const row of [user, tx]) assert.equal(row._id._bsontype, "ObjectId");
    assert.ok(isUuid(user.userId) && isUuid(tx.transactionId));
    const { integrationModels } = await import("../src/models/integration.js");
    const { Configuration, Log } = integrationModels();
    const result = await Configuration.updateOne({ _id: "external" }, { $set: { updatedBy: user._id } });
    assert.equal(result.matchedCount, 1);
    const integrationId = randomUUID();
    await Log.create({ integrationId, transactionId: tx._id, operation: "verify",
      status: "Success", createdAt: new Date() });
    const { publicConfiguration, logRows } = await import("../src/repositories/integration-repository.js");
    assert.equal((await publicConfiguration()).updatedBy, user.userId);
    assert.equal((await logRows({ integrationId }).next()).transactionId, tx.transactionId);
  } finally {
    try { await db.dropDatabase(); } finally { await client.close(); }
  }
});
