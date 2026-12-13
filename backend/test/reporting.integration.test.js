import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
test(
  "Reporting and integration: MongoDB, simulator, reports, RBAC, exports, audit, failure and timeout",
  { skip: !process.env.RUN_INTEGRATION },
  async () => {
    process.env.MONGODB_DATABASE =
      "finops_reporting_" + randomUUID().replaceAll("-", "");
    process.env.BOOTSTRAP_ADMIN_EMAIL = "admin@analytics.example";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "ReportingTest123!";
    const { connect, client, db } = await import("../src/db.js");
    const { upgradeRisk } = await import("../src/risk.js");
    const { initializeSecurity } = await import("../src/security/index.js");
    const { hashPassword } = await import("../src/security/crypto.js");
    const { createApp } = await import("../src/app.js");
    const { initiate, processTransfer } = await import("../src/transfers.js");
    await connect();
    await upgradeRisk();
    await initializeSecurity();
    const app = createApp().listen(0, "127.0.0.1");
    await new Promise((r) => app.once("listening", r));
    const base = `http://127.0.0.1:${app.address().port}/api`;
    const slow = http.createServer((req, res) => {
      if (req.url === "/api/health") {
        setTimeout(() => {
          res.end('{"status":"available"}');
        }, 600).unref();
      } else res.end("{}");
    });
    await new Promise((r) => slow.listen(0, "127.0.0.1", r));
    const slowUrl = `http://127.0.0.1:${slow.address().port}`;
    const realUrl =
      process.env.EXTERNAL_SERVICE_URL || "http://external-service:4000";
    process.env.EXTERNAL_SERVICE_ALLOWED_ORIGINS = [realUrl, slowUrl].join(",");
    const login = async (email) => {
      const res = await fetch(base + "/auth/jwt/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password: process.env.BOOTSTRAP_ADMIN_PASSWORD,
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 200, `JWT login for ${email}: ${body.error?.code ?? "unexpected response"}`);
      assert.ok(body.accessToken, `Missing access token for ${email}`);
      return body.accessToken;
    };
    const call = async (path, token, method = "GET", body) => {
      const res = await fetch(base + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return {
        status: res.status,
        contentDisposition: res.headers.get("content-disposition"),
        data: res.headers.get("content-type")?.includes("json")
          ? await res.json()
          : Buffer.from(await res.arrayBuffer()),
      };
    };
    const config = {
      serviceName: "Simulator",
      baseUrl: realUrl,
      timeout: 3000,
      authenticationType: process.env.EXTERNAL_API_KEY ? "Bearer" : "None",
      enabled: true,
    };
    try {
      const admin = await login("admin@analytics.example");
      assert.equal((await call("/reports/overview")).status, 401);
      assert.equal(
        (await call("/integrations/configuration", admin, "PUT", config))
          .status,
        200,
      );
      assert.equal(
        (await call("/integrations/test", admin, "POST", {})).data.data.status,
        "Success",
      );
      assert.equal(
        (
          await call("/integrations/test", admin, "POST", {
            ...config,
            baseUrl: slowUrl,
            timeout: 100,
          })
        ).data.data.errorMessage,
        "Request timed out",
      );
      await new Promise((r) => slow.close(r));
      assert.equal(
        (
          await call("/integrations/test", admin, "POST", {
            ...config,
            baseUrl: slowUrl,
            timeout: 100,
          })
        ).data.data.status,
        "Failed",
      );
      assert.equal(
        (
          await call("/integrations/configuration", admin, "PUT", {
            ...config,
            baseUrl: "http://169.254.169.254",
          })
        ).status,
        400,
      );
      const owner = randomUUID(),
        other = randomUUID(),
        a = randomUUID(),
        b = randomUUID(),
        c = randomUUID(),
        d = randomUUID();
      const stamp = new Date().toISOString();
      await db.collection("clients").insertMany([
        {
          clientId: owner,
          registrationNumber: "REPORT-A",
          companyName: "Owner",
          status: "Active",
          createdAt: stamp,
        },
        {
          clientId: other,
          registrationNumber: "REPORT-B",
          companyName: "Other",
          status: "Active",
          createdAt: stamp,
        },
      ]);
      await db.collection("accounts").insertMany([
        {
          accountId: a,
          accountNumber: "REPORT-A",
          clientId: owner,
          currency: "CAD",
          balanceMinor: 100000000,
          status: "Active",
          accountType: "Operating",
          createdAt: stamp,
        },
        {
          accountId: b,
          accountNumber: "REPORT-B",
          clientId: other,
          currency: "CAD",
          balanceMinor: 100000000,
          status: "Active",
          accountType: "Operating",
          createdAt: stamp,
        },
        {
          accountId: c,
          accountNumber: "REPORT-C",
          clientId: other,
          currency: "USD",
          balanceMinor: 100000,
          status: "Active",
          accountType: "Savings",
          createdAt: stamp,
        },
        {
          accountId: d,
          accountNumber: "REPORT-D",
          clientId: other,
          currency: "USD",
          balanceMinor: 0,
          status: "Active",
          accountType: "Savings",
          createdAt: stamp,
        },
      ]);
      for (const [email, roles, customerId] of [
        ["manager@analytics.example", ["Manager"]],
        ["customer@analytics.example", ["Customer"], owner],
        ["auditor@analytics.example", ["Auditor"]],
      ])
        await db.collection("users").insertOne({
          userId: randomUUID(),
          email: email.trim().toLowerCase(),
          roles,
          customerId,
          status: "Active",
          passwordHash: await hashPassword(
            process.env.BOOTSTRAP_ADMIN_PASSWORD,
          ),
        });
      const manager = await login("manager@analytics.example"),
        customer = await login("customer@analytics.example"),
        auditor = await login("auditor@analytics.example");
      assert.equal(
        (await call("/integrations/configuration", auditor, "PUT", config))
          .status,
        403,
      );
      assert.equal((await call("/reports/risk", customer)).status, 403);
      const staffAccounts = await call("/v1/accounts?search=Owner", admin);
      assert.equal(staffAccounts.status, 200);
      assert.ok(
        staffAccounts.data.data.some(
          (x) => x.accountId === a && x.clientName === "Owner",
        ),
      );
      const ownSearch = await call("/v1/accounts?search=REPORT-B", customer);
      assert.equal(ownSearch.status, 200);
      assert.equal(ownSearch.data.data.length, 0);
      assert.equal(
        (await call("/v1/approvals/policies", customer)).status,
        403,
      );
      const policies = await call("/v1/approvals/policies", admin);
      assert.equal(policies.status, 200);
      assert.ok(policies.data.data.some((x) => x.routes.Critical.length === 2));
      assert.equal(
        (await call("/integrations/verify-account/" + a, admin, "POST")).data
          .data.status,
        "Success",
      );
      const { record: t } = await initiate(
        {
          sourceAccountId: a,
          destinationAccountId: b,
          amountMinor: 100,
          currency: "CAD",
          description: "A5 simulation",
        },
        "analytics-low",
      );
      assert.equal(t.approvalStatus, "NotRequired");
      const completed = await processTransfer(t.transactionId);
      assert.equal(completed.status, "Completed");
      assert.equal(completed.externalStatus, "Completed");
      const tx = await db.collection("transactions").findOne({transactionId:t.transactionId});
      const savedLog = await db.collection("integrationLogs").findOne({transactionId:tx._id, operation:"SubmitTransaction"});
      const linked = await db.collection("transactions").findOne({_id:savedLog.transactionId});
      assert.equal(linked.transactionId,t.transactionId);
      assert.equal(savedLog.transactionId._bsontype,"ObjectId");
      const savedConfig = await db.collection("integrationConfigurations").findOne({_id:"external"});
      assert.equal(savedConfig.updatedBy._bsontype,"ObjectId");
      const actor = await db.collection("users").findOne({_id:savedConfig.updatedBy});
      assert.equal(actor.email,process.env.BOOTSTRAP_ADMIN_EMAIL);
      assert.ok(!("updatedByUuid" in savedConfig));
      assert.ok(!("transactionUuid" in savedLog));
      const settings = await call("/integrations/configuration", admin);
      assert.equal(settings.data.data.updatedBy,actor.userId);
      const hits = await call("/integrations/history?search="+t.transactionId,admin);
      assert.ok(hits.data.data.length > 0);
      assert.ok(hits.data.data.every(row=>row.transactionId===t.transactionId));
      const detail = await call("/integrations/history/"+savedLog.integrationId,admin);
      assert.equal(detail.data.data.transactionId,t.transactionId);
      const report = await call("/reports/integrations",admin);
      assert.ok(report.data.data.rows.some(row=>row.transactionId===t.transactionId));
      const again = await processTransfer(t.transactionId);
      assert.equal(
        again.externalTransactionId,
        completed.externalTransactionId,
      );
      assert.equal(
        await db.collection("integrationLogs").countDocuments({
          transactionId: tx._id,
          operation: "SubmitTransaction",
        }),
        1,
      );
      assert.equal(
        (
          await call(
            "/integrations/verify-status/" + t.transactionId,
            manager,
            "POST",
          )
        ).data.data.status,
        "Success",
      );
      const { record: high } = await initiate(
        {
          sourceAccountId: a,
          destinationAccountId: b,
          amountMinor: 12000000,
          currency: "CAD",
          description: "A5 approval gate",
        },
        "analytics-high",
      );
      await assert.rejects(processTransfer(high.transactionId), {
        code: "APPROVAL_REQUIRED",
      });
      assert.equal(
        await db
          .collection("integrationLogs")
          .countDocuments({ transactionId: (await db.collection("transactions").findOne({transactionId:high.transactionId}))._id }),
        0,
      );
      const { record: usd } = await initiate(
        {
          sourceAccountId: c,
          destinationAccountId: d,
          amountMinor: 100,
          currency: "USD",
          description: "Foreign owner",
        },
        "analytics-usd",
      );
      await processTransfer(usd.transactionId);
      const fin = (
        await call("/reports/financial?currency=CAD&status=Completed", manager)
      ).data.data;
      assert.equal(fin.summary.byCurrency.CAD.inflowsMinor, 100);
      assert.equal(fin.summary.byCurrency.CAD.outflowsMinor, 100);
      assert.equal(fin.summary.byCurrency.USD, undefined);
      assert.equal(fin.rows.length, 1);
      for (const type of [
        "financial",
        "transactions",
        "clients",
        "risk",
        "approvals",
        "integrations",
      ]) {
        const r = await call("/reports/" + type, manager);
        assert.equal(r.status, 200);
        assert.ok(Array.isArray(r.data.data.rows));
      }
      assert.equal(
        (
          await call(
            "/reports/financial?from=2027-01-01&to=2026-01-01",
            manager,
          )
        ).status,
        400,
      );
      assert.equal(
        (await call("/reports/financial?clientId=" + other, customer)).status,
        403,
      );
      const own = (await call("/reports/transactions", customer)).data.data;
      assert.ok(own.rows.every((r) => r.transactionId !== usd.transactionId));
      assert.ok(own.rows.every((r) => r.destinationAccountId === null));
      const csv = await call(
        "/reports/transactions/export?format=csv&currency=CAD&status=Completed",
        customer,
      );
      assert.equal(csv.status, 200);
      assert.equal(csv.contentDisposition, 'attachment; filename="finops-enterprise-transactions-report.csv"');
      assert.ok(csv.data.toString().includes(t.transactionId));
      assert.ok(!csv.data.toString().includes(usd.transactionId));
      assert.ok(!csv.data.toString().includes(b));
      const pdf = await call(
        "/reports/financial/export?format=pdf&currency=CAD",
        manager,
      );
      assert.equal(pdf.status, 200);
      assert.equal(pdf.contentDisposition, 'attachment; filename="finops-enterprise-financial-report.pdf"');
      assert.ok(pdf.data.toString().includes("/Author (FinOps Enterprise)"));
      assert.ok(pdf.data.toString().startsWith("%PDF-1.4"));
      const history = await call(
        "/integrations/history?status=Success&page=1&pageSize=2",
        auditor,
      );
      assert.equal(history.status, 200);
      assert.equal(history.data.data.length, 2);
      assert.equal(
        (
          await call(
            "/integrations/history/" + history.data.data[0].integrationId,
            auditor,
          )
        ).status,
        200,
      );
      assert.ok(
        await db
          .collection("securityAuditEvents")
          .countDocuments({ eventType: "INTEGRATION_CONFIGURATION_UPDATED" }),
      );
    } finally {
      if (slow.listening) await new Promise((r) => slow.close(r));
      await new Promise((r) => app.close(r));
      await db.dropDatabase();
      await client.close();
    }
  },
);
