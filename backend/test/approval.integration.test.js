import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
test(
  "approval gates, sequential roles, rejection and historical protection",
  { skip: !process.env.RUN_INTEGRATION },
  async () => {
    process.env.MONGODB_DATABASE =
      "finops_risk_" + randomUUID().replaceAll("-", "");
    const { client, db, connect, accounts, clients, transactions } =
      await import("../src/db.js");
    const { risk, upgradeRisk } = await import("../src/risk.js");
    const { initiate, processTransfer } = await import("../src/transfers.js");
    await connect();
    await upgradeRisk();
    try {
      await db.collection("users").insertMany([
        {
          userId: "ACTOR-OLIVIA-CHEN",
          status: "Active",
          roles: ["Operations Reviewer"],
        },
        {
          userId: "ACTOR-DANIEL-BROOKS",
          status: "Active",
          roles: ["Senior Reviewer"],
        },
      ]);
      const owner = randomUUID(),
        a = randomUUID(),
        b = randomUUID();
      await clients.insertOne({
        clientId: owner,
        registrationNumber: "A3",
        status: "Active",
      });
      await accounts.insertMany([
        {
          accountId: a,
          accountNumber: "A",
          clientId: owner,
          status: "Active",
          currency: "CAD",
          balanceMinor: 100_000_000,
        },
        {
          accountId: b,
          accountNumber: "B",
          clientId: owner,
          status: "Active",
          currency: "CAD",
          balanceMinor: 0,
        },
      ]);
      const body = {
        sourceAccountId: a,
        destinationAccountId: b,
        amountMinor: 12_000_000,
        currency: "CAD",
        description: "Approval test",
      };
      const { record: t } = await initiate(body, "approval-1");
      assert.equal(t.riskLevel, "High");
      await assert.rejects(processTransfer(t.transactionId), {
        code: "APPROVAL_REQUIRED",
      });
      const w = t.approvalWorkflowId;
      const decide = (actorId, decision, idempotencyKey) =>
        risk.submitDecision(w, {
          actorId,
          decision,
          idempotencyKey,
          comments: "Test review",
        });
      await assert.rejects(
        decide("ACTOR-DANIEL-BROOKS", "Approved", "decision-0"),
        { code: "INVALID_ACTOR" },
      );
      const d = await decide("ACTOR-OLIVIA-CHEN", "Approved", "decision-1");
      assert.equal(
        (await decide("ACTOR-OLIVIA-CHEN", "Approved", "decision-1"))
          .decisionId,
        d.decisionId,
      );
      await assert.rejects(processTransfer(t.transactionId), {
        code: "APPROVAL_REQUIRED",
      });
      await decide("ACTOR-DANIEL-BROOKS", "Approved", "decision-2");
      assert.equal(
        (await processTransfer(t.transactionId)).status,
        "Completed",
      );
      assert.equal(
        (await accounts.findOne({ accountId: b })).balanceMinor,
        12_000_000,
      );
      const { record: r } = await initiate(body, "approval-2");
      await risk.submitDecision(r.approvalWorkflowId, {
        actorId:
          r.riskLevel === "Critical"
            ? "ACTOR-DANIEL-BROOKS"
            : "ACTOR-OLIVIA-CHEN",
        decision: "Rejected",
        comments: "Test rejection",
        idempotencyKey: "decision-3",
      });
      assert.equal((await processTransfer(r.transactionId)).status, "Rejected");
      assert.equal(
        (await accounts.findOne({ accountId: b })).balanceMinor,
        12_000_000,
      );
      const old = randomUUID();
      await transactions.insertOne({
        transactionId: old,
        referenceNumber: "legacy",
        status: "Pending",
      });
      await upgradeRisk();
      await assert.rejects(processTransfer(old), {
        code: "RISK_ASSESSMENT_REQUIRED",
      });
    } finally {
      await db.dropDatabase();
      await client.close();
    }
  },
);
