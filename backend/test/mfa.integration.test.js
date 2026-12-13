import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { totp } from "../src/security/mfa.js";
import { digest } from "../src/security/crypto.js";

test(
  "2FA enrollment, protected access, JWT/session challenge, expiry, attempt cap, recovery, revocation and audit",
  { skip: !process.env.RUN_INTEGRATION },
  async () => {
    process.env.MONGODB_DATABASE =
      "finops_mfa_" + randomUUID().replaceAll("-", "");
    const email = (process.env.BOOTSTRAP_ADMIN_EMAIL = "mfa@test.example");
    const password = (process.env.BOOTSTRAP_ADMIN_PASSWORD =
      "SecurityTest123!");
    process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    const { client, db, connect } = await import("../src/db.js");
    await connect();
    await (await import("../src/risk.js")).upgradeRisk();
    await (await import("../src/security/index.js")).initializeSecurity();
    const { createApp } = await import("../src/app.js");
    const server = createApp().listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    let requestNumber = 0;
    // Distinct simulated proxy IPs isolate the persistent per-account limit from the existing IP limit.
    async function call(path, method = "GET", body, headers = {}) {
      const r = await fetch(
        `http://127.0.0.1:${server.address().port}/api${path}`,
        {
          method,
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": `192.0.2.${++requestNumber}`,
            ...headers,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      );
      return {
        status: r.status,
        body: r.status === 204 ? null : await r.json(),
        cookies: r.headers.getSetCookie().map((x) => x.split(";")[0]),
      };
    }
    const login = (mode) =>
      call(`/auth/${mode}/login`, "POST", { email, password });
    const bearer = (r) => ({ Authorization: `Bearer ${r.body.accessToken}` });
    const session = (r) => ({
      Cookie: r.cookies.find((x) => x.startsWith("finops.sid=")),
      "X-CSRF-Token": r.body.csrfToken,
    });
    const verify = (challenge, code) =>
      call("/auth/mfa/login/verify", "POST", {
        challengeToken: challenge.body.challengeToken,
        code,
      });
    const users = db.collection("users");
    try {
      const a = await login("session");
      assert.equal(a.status, 200);
      const oldJwt = await login("jwt");
      assert.equal(oldJwt.status, 200);
      const ah = session(a);
      assert.equal(
        (
          await call(
            "/auth/mfa/enroll",
            "POST",
            { password },
            { Cookie: ah.Cookie },
          )
        ).status,
        403,
      );
      assert.equal(
        (await call("/auth/mfa/enroll", "POST", { password: "wrong" }, ah))
          .status,
        403,
      );
      const setup = await call("/auth/mfa/enroll", "POST", { password }, ah);
      assert.equal(setup.status, 200);
      const seed = setup.body.secret;
      assert.ok(
        !(
          await db.collection("mfaEnrollments").findOne({ _id: a.body.user.id })
        ).encryptedSecret.includes(seed),
      );
      const current = Math.floor(Date.now() / 30000);
      const enrolled = await call(
        "/auth/mfa/enable",
        "POST",
        { code: totp(seed, current) },
        ah,
      );
      assert.equal(enrolled.status, 200);
      const recovery = enrolled.body.recoveryCodes;
      assert.equal(recovery.length, 10);
      const stored = await users.findOne({ userId: a.body.user.id });
      assert.equal(stored.mfa.recoveryHashes.length, 10);
      assert.ok(!JSON.stringify(stored).includes(seed));
      assert.ok(!JSON.stringify(stored).includes(recovery[0]));
      assert.equal((await call("/auth/me", "GET", undefined, ah)).status, 401);
      assert.equal(
        (await call("/auth/me", "GET", undefined, bearer(oldJwt))).status,
        401,
      );
      assert.equal(
        (
          await call("/auth/jwt/refresh", "POST", undefined, {
            Cookie: oldJwt.cookies.find((x) => x.startsWith("finops.refresh=")),
          })
        ).status,
        401,
      );
      const pending = await login("session");
      assert.equal(pending.status, 202);
      assert.equal(pending.body.mfaRequired, true);
      assert.equal(pending.body.user, undefined);
      assert.equal(pending.body.csrfToken, undefined);
      assert.equal((await call("/auth/me")).status, 401);
      assert.equal((await verify(pending, totp(seed, current))).status, 401); // enrollment code cannot be reused
      const completed = await verify(pending, totp(seed, current + 1));
      assert.equal(completed.status, 200);
      assert.equal(completed.body.user.mfaEnabled, true);
      assert.equal(completed.body.user.mfa, undefined);
      assert.equal(completed.body.user.authVersion, undefined);
      assert.equal(
        (await call("/auth/me", "GET", undefined, session(completed))).status,
        200,
      );
      assert.equal((await verify(pending, recovery[1])).status, 401);
      const j = await login("jwt");
      assert.equal(j.status, 202);
      assert.equal(j.body.accessToken, undefined);
      assert.ok(
        !j.cookies.some(
          (x) => x.startsWith("finops.refresh=") && x !== "finops.refresh=",
        ),
      );
      assert.equal((await verify(j, totp(seed, current + 1))).status, 401);
      const pair = await Promise.all([
        verify(j, recovery[1]),
        verify(j, recovery[1]),
      ]);
      assert.deepEqual(pair.map((x) => x.status).sort(), [200, 401]);
      const issued = pair.find((x) => x.status === 200);
      assert.equal(
        (await call("/auth/me", "GET", undefined, bearer(issued))).status,
        200,
      );
      assert.equal(
        (await call("/auth/mfa/status", "GET", undefined, bearer(issued))).body
          .recoveryCodesRemaining,
        9,
      );
      const replay = await login("jwt");
      assert.equal((await verify(replay, recovery[1])).status, 401);
      const expired = await login("jwt");
      await db
        .collection("mfaChallenges")
        .updateOne(
          { _id: digest(expired.body.challengeToken) },
          { $set: { expiresAt: new Date(0) } },
        );
      assert.equal((await verify(expired, recovery[2])).status, 401);
      const capped = await login("session");
      await db
        .collection("mfaChallenges")
        .updateOne(
          { _id: digest(capped.body.challengeToken) },
          { $set: { attempts: 5 } },
        );
      assert.equal((await verify(capped, recovery[2])).status, 401);
      const disabled = await call(
        "/auth/mfa/disable",
        "POST",
        { code: recovery[2] },
        bearer(issued),
      );
      assert.equal(disabled.status, 200);
      assert.equal(
        (await call("/auth/me", "GET", undefined, bearer(issued))).status,
        401,
      );
      const normal = await login("jwt");
      assert.equal(normal.status, 200);
      assert.equal(normal.body.user.mfaEnabled, false);
      const events = await db
        .collection("securityAuditEvents")
        .find({ eventType: { $regex: "^AUTH_MFA" } })
        .toArray();
      for (const type of [
        "AUTH_MFA_ENABLED",
        "AUTH_MFA_CHALLENGE",
        "AUTH_MFA_FAILURE",
        "AUTH_MFA_SUCCESS",
        "AUTH_MFA_DISABLED",
      ])
        assert.ok(events.some((x) => x.eventType === type));
      assert.ok(!JSON.stringify(events).includes(seed));
      assert.ok(!JSON.stringify(events).includes(recovery[0]));
    } finally {
      await new Promise((r) => server.close(r));
      await db.dropDatabase();
      await client.close();
    }
  },
);
