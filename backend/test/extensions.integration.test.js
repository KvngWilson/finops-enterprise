import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { totp } from "../src/security/mfa.js";

// Uses the same isolated MongoDB pattern as the existing integration suites.
// No external service calls and no modifications to the deployment database.
test("Extension API acceptance: profile settings, evidence, preview, alerts, policy/SLA, MFA and cash flow", { skip: !process.env.RUN_INTEGRATION }, async () => {
  process.env.MONGODB_DATABASE = "finops_ext_" + randomUUID().replaceAll("-", "");
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL = "admin@extension.example";
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD = "ExtensionTest123!";
  process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  const { client, db, connect } = await import("../src/db.js");
  let server;
  try {
    await connect();
    await (await import("../src/risk.js")).upgradeRisk();
    await (await import("../src/security/index.js")).initializeSecurity();
    const { createApp } = await import("../src/app.js");
    server = createApp().listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function call(path, token, method = "GET", body, headers = {}) {
      const response = await fetch(base + path, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const payload = response.headers.get("content-type")?.includes("json") ? await response.json() : await response.text();
      return { status: response.status, payload, headers: response.headers };
    }
    async function expectStatus(expected, ...args) {
      const response = await call(...args);
      assert.equal(response.status, expected, `${args[2] || "GET"} ${args[0]}: ${response.payload?.error?.code || "unexpected status"}`);
      return response.payload;
    }
    async function login(userEmail) {
      return (await expectStatus(200, "/auth/jwt/login", null, "POST", { email: userEmail, password })).accessToken;
    }
    const admin = await login(email);
    const clientInput = { companyName: "Synthetic client", registrationNumber: "EXT-1", industry: "Technology", country: "Canada", contactEmail: "owner@example.com", contactPhone: "555-0100", legalAddress: "Example street", website: "https://example.com", contactName: "Sample owner" };
    const owner = (await expectStatus(201, "/v1/clients", admin, "POST", clientInput)).data;
    assert.equal(owner.legalAddress, clientInput.legalAddress);
    const other = (await expectStatus(201, "/v1/clients", admin, "POST", { ...clientInput, registrationNumber: "EXT-2" })).data;
    const source = (await expectStatus(201, "/v1/accounts", admin, "POST", { clientId: owner.clientId, accountType: "Operating", currency: "CAD", balanceMinor: 20000000 })).data;
    const destination = (await expectStatus(201, "/v1/accounts", admin, "POST", { clientId: other.clientId, accountType: "Operating", currency: "CAD", balanceMinor: 0 })).data;
    const edited = (await expectStatus(200, `/v1/accounts/${source.accountId}`, admin, "PATCH", { nickname: "Operating reserve" })).data;
    assert.equal(edited.nickname, "Operating reserve");
    assert.equal(edited.balanceMinor, source.balanceMinor);
    await expectStatus(400, `/v1/accounts/${source.accountId}`, admin, "PATCH", { balanceMinor: 0 });
    const customerEmail = "customer@extension.example";
    const user = (await expectStatus(201, "/users", admin, "POST", { email: customerEmail, password, firstName: "Synthetic", lastName: "Customer", roles: ["Customer"], customerId: owner.clientId })).data;
    const customer = await login(customerEmail);
    await expectStatus(403, `/v1/accounts/${source.accountId}`, customer, "PATCH", { nickname: "Not authorized" });
    await expectStatus(409, `/users/${user.id}/mfa-policy`, admin, "PATCH", { required: true });
    const transfer = { sourceAccountId: source.accountId, destinationAccountId: destination.accountId, amountMinor: 10000000, currency: "CAD", description: "Synthetic high-risk transfer" };
    await expectStatus(403, "/v1/risk/preview", customer, "POST", transfer);
    const preview = (await expectStatus(200, "/v1/risk/preview", admin, "POST", transfer)).data;
    assert.equal(preview.advisory, true);
    assert.equal(preview.riskLevel, "High");
    assert.deepEqual(preview.requiredRoles, ["OperationsReviewer", "SeniorReviewer"]);
    assert.equal(await db.collection("risk_assessments").countDocuments({}), 0);
    const draft = (await expectStatus(201, "/v1/approvals/policies", admin, "POST", { name: "Synthetic review policy", description: "Versioned SLA test", slaMinutes: { Medium: 60, High: 30, Critical: 15 } })).data;
    await expectStatus(400, "/v1/approvals/policies", admin, "POST", { name: "Invalid", description: "Attempted override", routes: { High: [] } });
    await expectStatus(403, `/v1/approvals/policies/${draft.policyKey}/activate`, customer, "POST", {});
    await expectStatus(200, `/v1/approvals/policies/${draft.policyKey}/activate`, admin, "POST", {});
    assert.equal(await db.collection("approval_policies").countDocuments({ status: "Active" }), 1);
    const tx = (await expectStatus(201, "/v1/transactions", customer, "POST", transfer, { "Idempotency-Key": randomUUID() })).data;
    const workflow = (await expectStatus(200, `/v1/approval-workflows/${tx.approvalWorkflowId}`, admin)).data;
    assert.equal(workflow.approvalPolicyVersion, draft.version);
    assert.equal(workflow.slaMinutes, 30);
    assert.equal(Date.parse(workflow.dueAt) - Date.parse(workflow.createdAt), 30 * 60000);
    assert.deepEqual(workflow.requiredStages.map(s => s.requiredRole), ["OperationsReviewer", "SeniorReviewer"]);
    const docPath = `/v1/transactions/${tx.transactionId}/documents`;
    const doc = { name: "Review.txt", content: "Synthetic supporting evidence", slot: 1 };
    await expectStatus(403, docPath, customer);
    await expectStatus(403, docPath, customer, "POST", doc);
    const uploaded = (await expectStatus(201, docPath, admin, "POST", doc)).data;
    assert.equal(uploaded.content, undefined);
    assert.match(uploaded.sha256, /^[a-f0-9]{64}$/);
    await expectStatus(409, docPath, admin, "POST", doc);
    const downloads = await call(`${docPath}/1`, admin);
    assert.equal(downloads.status, 200);
    assert.equal(downloads.payload, doc.content);
    assert.equal(downloads.headers.get("content-disposition"), 'attachment; filename="Review.txt"');
    const alerts = (await expectStatus(200, "/v1/risk/alerts", admin)).data;
    assert.equal(alerts[0].assessmentId, tx.riskAssessmentId);
    const ack = (await expectStatus(200, `/v1/risk/alerts/${tx.riskAssessmentId}/acknowledge`, admin, "POST", {})).data;
    assert.ok(ack.acknowledgedAt);
    assert.equal((await expectStatus(200, "/v1/risk/alerts", admin)).data[0].acknowledgedAt, ack.acknowledgedAt);
    assert.equal((await expectStatus(200, "/v1/risk/analytics", admin)).data.days.length, 30);
    // Backdate only an isolated workflow's deadline to verify the overdue read model.
    await db.collection("approval_workflows").updateOne({ workflowId: tx.approvalWorkflowId }, { $set: { dueAt: new Date(Date.now() - 60000).toISOString() } });
    const overdue = await expectStatus(200, "/v1/approval-workflows?overdue=true", admin);
    assert.equal(overdue.pagination.total, 1);
    assert.equal((await expectStatus(200, "/v1/approvals/dashboard", admin)).data.overdue, 1);
    // A completed synthetic record isolates report semantics from external processing.
    const stamp = new Date().toISOString();
    await db.collection("transactions").insertOne({ transactionId: randomUUID(), referenceNumber: "EXT-COMPLETED", sourceAccountId: source.accountId, destinationAccountId: destination.accountId, amountMinor: 500, currency: "CAD", transactionType: "Transfer", status: "Completed", createdAt: stamp, processedAt: stamp });
    const cashFlow = (await expectStatus(200, "/reports/financial?currency=CAD", customer)).data.cashFlow;
    assert.deepEqual(cashFlow, [{ month: stamp.slice(0, 7), currency: "CAD", inflowsMinor: 0, outflowsMinor: 500, netCashFlowMinor: -500 }]);
    const enrollment = await expectStatus(200, "/auth/mfa/enroll", customer, "POST", { password });
    const enabled = await expectStatus(200, "/auth/mfa/enable", customer, "POST", { code: totp(enrollment.secret, Math.floor(Date.now()/30000)) });
    await expectStatus(200, `/users/${user.id}/mfa-policy`, admin, "PATCH", { required: true });
    const challenge = await expectStatus(202, "/auth/jwt/login", null, "POST", { email: customerEmail, password });
    const verified = await expectStatus(200, "/auth/mfa/login/verify", null, "POST", { challengeToken: challenge.challengeToken, code: enabled.recoveryCodes[0] });
    assert.equal(verified.user.mfaRequired, true);
    await expectStatus(403, "/auth/mfa/disable", verified.accessToken, "POST", { code: enabled.recoveryCodes[1] });
    assert.equal((await expectStatus(200, "/auth/mfa/status", verified.accessToken)).recoveryCodesRemaining, 9);
    await expectStatus(200, `/users/${user.id}/mfa-policy`, admin, "PATCH", { required: false });
    await expectStatus(401, "/auth/me", verified.accessToken);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await db.dropDatabase();
    await client.close();
  }
});
