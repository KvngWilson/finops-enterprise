import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
test(
  "Mongo replica set HTTP workflow: idempotency, competing debits, terminal replay, migration-independent balances",
  { skip: !process.env.RUN_INTEGRATION },
  async () => {
    process.env.MONGODB_DATABASE =
      "finops_test_" + randomUUID().replaceAll("-", "");
    const { client, db, connect, accounts } = await import("../src/db.js");
    const { createApp } = await import("../src/app.js");
    await connect();
    await (await import("../src/risk.js")).upgradeRisk();
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "TestPassword123!";
    await (await import("../src/security/index.js")).initializeSecurity();
    const { hashPassword } = await import("../src/security/crypto.js");
    const server = createApp().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${server.address().port}/api/v1`;
    let accessToken;
    const login = async (email) => {
      const r = await fetch(base.replace("/v1", "/auth") + "/jwt/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "TestPassword123!" }),
      });
      assert.equal(r.status, 200);
      accessToken = (await r.json()).accessToken;
    };
    const call = async (path, method = "GET", body, key) => {
      const res = await fetch(base + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + accessToken,
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, ...(await res.json()) };
    };
    try {
      await login(process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@finops.example");
      const owner = await call("/clients", "POST", {
        companyName: "Test",
        registrationNumber: "TEST",
        industry: "Technology",
        country: "Canada",
        contactEmail: "test@example.com",
        contactPhone: "555",
      });
      assert.equal(owner.status, 201);
      const make = (balanceMinor) =>
        call("/accounts", "POST", {
          clientId: owner.data.clientId,
          accountType: "Operating",
          currency: "CAD",
          balanceMinor,
        });
      const a = (await make(10000)).data,
        b = (await make(0)).data;
      const input = {
        sourceAccountId: a.accountId,
        destinationAccountId: b.accountId,
        amountMinor: 7000,
        currency: "CAD",
        description: "Test",
      };
      await db.collection("users").insertMany([
        {
          userId: randomUUID(),
          email: "cus@test.example",
          status: "Active",
          roles: ["Customer"],
          customerId: owner.data.clientId,
          passwordHash: await hashPassword("TestPassword123!"),
        },
        {
          userId: randomUUID(),
          email: "mgr@test.example",
          status: "Active",
          roles: ["Manager"],
          passwordHash: await hashPassword("TestPassword123!"),
        },
      ]);
      await login("cus@test.example");
      const duplicates = await Promise.all(
        Array.from({ length: 5 }, () =>
          call("/transactions", "POST", input, "same-key"),
        ),
      );
      assert.equal(duplicates.filter((x) => x.status === 201).length, 1);
      assert.equal(
        new Set(duplicates.map((x) => x.data.transactionId)).size,
        1,
      );
      assert.equal(
        (
          await call(
            "/transactions",
            "POST",
            { ...input, amountMinor: 1 },
            "same-key",
          )
        ).status,
        409,
      );
      const second = await call("/transactions", "POST", input, "second-key");
      const ids = [duplicates[0].data.transactionId, second.data.transactionId];
      await login("mgr@test.example");
      const outcomes = await Promise.all(
        ids.map((x) => call(`/transactions/${x}/process`, "POST")),
      );
      assert.deepEqual(outcomes.map((x) => x.data.status).sort(), [
        "Completed",
        "Rejected",
      ]);
      const finished = await Promise.all(
        ids.map((x) => call(`/transactions/${x}/process`, "POST")),
      );
      assert.deepEqual(
        finished.map((x) => x.data.status),
        outcomes.map((x) => x.data.status),
      );
      assert.equal(
        (await accounts.findOne({ accountId: a.accountId })).balanceMinor,
        3000,
      );
      assert.equal(
        (await accounts.findOne({ accountId: b.accountId })).balanceMinor,
        7000,
      );
      await login("cus@test.example");
      const third = await call(
        "/transactions",
        "POST",
        { ...input, amountMinor: 1000 },
        "third-key",
      );
      await login("mgr@test.example");
      const same = await Promise.all(
        Array.from({ length: 4 }, () =>
          call(`/transactions/${third.data.transactionId}/process`, "POST"),
        ),
      );
      assert.ok(same.every((x) => x.data.status === "Completed"));
      assert.equal(
        (await accounts.findOne({ accountId: a.accountId })).balanceMinor,
        2000,
      );
      assert.equal(
        (await accounts.findOne({ accountId: b.accountId })).balanceMinor,
        8000,
      );
    } finally {
      await new Promise((r) => server.close(r));
      await db.dropDatabase();
      await client.close();
    }
  },
);
