import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
test(
  "HTTP authentication, ownership, revocation, refresh replay, suspended user and audit",
  { skip: !process.env.RUN_INTEGRATION },
  async () => {
    process.env.MONGODB_DATABASE =
      "finops_auth_" + randomUUID().replaceAll("-", "");
    process.env.BOOTSTRAP_ADMIN_EMAIL = "admin@test.example";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "SecurityTest123!";
    const { client, db, connect } = await import("../src/db.js");
    await connect();
    await (await import("../src/risk.js")).upgradeRisk();
    await (await import("../src/security/index.js")).initializeSecurity();
    const { createApp } = await import("../src/app.js");
    const server = createApp().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const call = async (path, method = "GET", body, headers = {}) => {
      const r = await fetch(base + path, {
        method,
        headers: { "Content-Type": "application/json", ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return {
        status: r.status,
        body: r.status === 204 ? null : await r.json(),
        cookie: r.headers.get("set-cookie")?.split(";")[0],
      };
    };
    const pw = "SecurityTest123!";
    try {
      assert.equal((await call("/v1/accounts")).status, 401);
      assert.equal(
        (
          await call("/auth/session/login", "POST", {
            email: "admin@test.example",
            password: "wrong",
          })
        ).status,
        401,
      );
      const a = await call("/auth/session/login", "POST", {
        email: "admin@test.example",
        password: pw,
      });
      assert.equal(a.status, 200);
      const ah = { Cookie: a.cookie, "X-CSRF-Token": a.body.csrfToken };
      assert.equal((await call("/auth/me", "GET", undefined, ah)).status, 200);
      assert.equal(
        (await call("/users", "POST", {}, { Cookie: a.cookie })).status,
        403,
      );
      const owner = randomUUID(),
        other = randomUUID(),
        acc = randomUUID(),
        foreign = randomUUID();
      await db.collection("clients").insertMany([
        { clientId: owner, registrationNumber: "A", status: "Active" },
        { clientId: other, registrationNumber: "B", status: "Active" },
      ]);
      await db.collection("accounts").insertMany([
        {
          accountId: acc,
          clientId: owner,
          accountNumber: "A",
          status: "Active",
        },
        {
          accountId: foreign,
          clientId: other,
          accountNumber: "B",
          status: "Active",
        },
      ]);
      const u = await call(
        "/users",
        "POST",
        {
          email: "customer@test.example",
          firstName: "Test",
          lastName: "Customer",
          password: pw,
          roles: ["Customer"],
          customerId: owner,
        },
        ah,
      );
      assert.equal(u.status, 201);
      const t = await call("/auth/jwt/login", "POST", {
        email: "customer@test.example",
        password: pw,
      });
      assert.equal(t.status, 200);
      const th = { Authorization: "Bearer " + t.body.accessToken };
      assert.equal(
        (await call("/v1/accounts/" + foreign, "GET", undefined, th)).status,
        404,
      );
      assert.equal(
        (await call("/v1/accounts?clientId=" + other, "GET", undefined, th))
          .body.data.length,
        1,
      );
      assert.equal((await call("/roles", "POST", {}, th)).status, 403);
      const r = await call("/auth/jwt/refresh", "POST", undefined, {
        Cookie: t.cookie,
      });
      assert.equal(r.status, 200);
      assert.equal(
        (
          await call("/auth/jwt/refresh", "POST", undefined, {
            Cookie: t.cookie,
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await call("/auth/me", "GET", undefined, {
            Authorization: "Bearer " + r.body.accessToken,
          })
        ).status,
        401,
      );
      const t2 = await call("/auth/jwt/login", "POST", {
        email: "customer@test.example",
        password: pw,
      });
      assert.equal(
        (
          await call(
            "/users/" + u.body.data.id + "/status",
            "PATCH",
            { status: "Suspended" },
            ah,
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await call("/auth/me", "GET", undefined, {
            Authorization: "Bearer " + t2.body.accessToken,
          })
        ).status,
        401,
      );
      const sessions = await call("/auth/sessions", "GET", undefined, ah);
      assert.ok(sessions.body.data.some((s) => s.current));
      assert.equal(
        (
          await call(
            "/auth/sessions/" + sessions.body.data.find((s) => s.current)._id,
            "DELETE",
            undefined,
            ah,
          )
        ).status,
        204,
      );
      assert.equal((await call("/auth/me", "GET", undefined, ah)).status, 401);
      assert.ok(
        (await db
          .collection("securityAuditEvents")
          .countDocuments({ eventType: "AUTH_ACCESS_DENIED" })) > 0,
      );
    } finally {
      await new Promise((r) => server.close(r));
      await db.dropDatabase();
      await client.close();
    }
  },
);
