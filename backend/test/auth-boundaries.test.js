import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, jwtVerify } from "jose";
import { createAuthorization } from "../src/security/authorization.js";
import { createSessionLifecycle } from "../src/security/session-lifecycle.js";
import { mountTokenRoutes } from "../src/security/token-routes.js";
import { mountOidcRoutes } from "../src/security/oidc-routes.js";
import { digest } from "../src/security/crypto.js";

const now = () => new Date();
const date = (ms) => new Date(Date.now() + ms);
const noop = async () => {};
const event = async () => {};
const fixture = () => ({ userId: "user", roles: ["Customer"], customerId: "owner", authVersion: "v1", mfa: {} });
const req = (headers = {}, method = "GET", path = "/me") => ({
  get: (name) => headers[name.toLowerCase()], method, path, sessionID: "session",
  session: { userId: "user", csrf: "csrf" }, cookies: {},
});
function authFor(user, registry, extra = {}) {
  const collection = { findOne: async () => registry, updateOne: noop };
  return createAuthorization({ sessions: collection, families: collection,
    active: async () => user, permissions: async () => ["accounts.own.read"],
    event, now, date, ...extra });
}
test("session authorization preserves MFA revision and CSRF enforcement", async () => {
  const u = fixture(), row = { userId: u.userId, authVersion: "v1", mfaVerified: true, provider: "local", createdAt: now() };
  let count = 0;
  const next = () => count++;
  await authFor(u, row).auth(req(), {}, next);
  await assert.rejects(authFor(u, row).auth(req({}, "POST"), {}, next), { status: 403 });
  await authFor(u, row).auth(req({ "x-csrf-token": "csrf" }, "POST"), {}, next);
  await assert.rejects(authFor(u, { ...row, authVersion: "old" }).auth(req(), {}, next), { status: 401 });
  await assert.rejects(authFor(u, { ...row, mfaVerified: false }).auth(req(), {}, next), { status: 401 });
  assert.equal(count, 2);
});
test("issuance rejects incomplete MFA before touching persistence; JWT remains verifiable", async () => {
  const keys = await generateKeyPair("RS256");
  const u = fixture(), calls = [];
  const lifecycle = createSessionLifecycle({
    getPrivateKey: () => keys.privateKey,
    users: { updateOne: async () => calls.push("user") },
    families: { insertOne: async (row) => calls.push(row) },
    refresh: { insertOne: async (row) => calls.push(row) },
    now, date, cookie: () => ({ httpOnly: true }), safeUser: async () => ({ id: u.userId }), event,
  });
  const request = { ...req(), session: {} };
  await assert.rejects(lifecycle.loginSession(request, u, "local", {}), { code: "MFA_REQUIRED" });
  await assert.rejects(lifecycle.loginJwt(request, {}, u), { code: "MFA_REQUIRED" });
  assert.equal(calls.length, 0);
  let refreshCookie, result;
  const res = { cookie(name, value) { assert.equal(name, "finops.refresh"); refreshCookie = value; return this; }, json(body) { result = body; } };
  await lifecycle.loginJwt(request, res, u, true);
  const [family, refresh] = calls;
  assert.equal(family.mfaVerified, true);
  assert.equal(family.authVersion, "v1");
  assert.equal(refresh._id, digest(refreshCookie));
  assert.equal(refresh.family, family._id);
  const { payload } = await jwtVerify(result.accessToken, keys.publicKey, { issuer: "finops", audience: "finops-api" });
  assert.equal(payload.sid, family._id);
  assert.equal(payload.sub, u.userId);
  let passed = false;
  await authFor(u, family, { getPublicKey: () => keys.publicKey }).auth(req({ authorization: "Bearer " + result.accessToken }), {}, () => { passed = true; });
  assert.ok(passed);
});
function registrar() {
  const handlers = new Map();
  const router = Object.fromEntries(["get", "post", "delete"].map((method) => [method, (path, ...fns) => handlers.set(method + " " + path, fns.at(-1))]));
  return { router, handlers };
}
test("refresh replay still revokes the family within the transaction", async () => {
  const { router, handlers } = registrar();
  const updates = [];
  let ended = false;
  const tx = { withTransaction: async (fn) => fn(), endSession: async () => { ended = true; } };
  mountTokenRoutes(router, {
    client: { startSession: () => tx },
    refresh: { findOne: async () => ({ family: "family", used: true }) },
    families: { findOne: async () => ({ _id: "family" }), updateOne: async (...args) => updates.push(args) },
    refreshLimiter: noop, auth: noop, event, now,
  });
  await assert.rejects(handlers.get("post /jwt/refresh")({ cookies: { "finops.refresh": "old" } }, {}), { code: "INVALID_REFRESH" });
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], [{ _id: "family" }, { $set: { revoked: true } }, { session: tx }]);
  assert.ok(ended);
});
test("OIDC start uses PKCE and a mismatched callback is consumed without contacting the provider", async () => {
  const previous = process.env.KEYCLOAK_CLIENT_SECRET;
  process.env.KEYCLOAK_CLIENT_SECRET = "test-only";
  try {
    const { router, handlers } = registrar();
    const request = { session: {}, query: {} };
    let location;
    const res = { redirect: (url) => { location = url; } };
    mountOidcRoutes(router, { auth: noop, limiter: noop, event, save: noop, origin: () => "http://localhost:3128", now, date });
    await handlers.get("get /keycloak")(request, res);
    const url = new URL(location), flow = request.session.oidc;
    assert.equal(url.searchParams.get("state"), flow.state);
    assert.equal(url.searchParams.get("nonce"), flow.nonce);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("code_challenge"), Buffer.from(digest(flow.verifier), "hex").toString("base64url"));
    request.query = { state: "incorrect", code: "test" };
    await handlers.get("get /keycloak/callback")(request, res);
    assert.equal(location, "/?authError=provider");
    assert.equal(request.session.oidc, undefined);
  } finally {
    if (previous === undefined) delete process.env.KEYCLOAK_CLIENT_SECRET;
    else process.env.KEYCLOAK_CLIENT_SECRET = previous;
  }
});
