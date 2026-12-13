import { newUserIdentity, prepareUsers } from "../models/user-identity.js";
import express from "express";
import session from "express-session";
import MongoStore from "connect-mongo";
import cookieParser from "cookie-parser";
import { createAuthLimiters } from "./rate-limits.js";
import {
  importPKCS8,
  importSPKI,
} from "jose";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { db, client, accounts, transactions } from "../db.js";
import { fail } from "../domain.js";
import { secret, digest, hashPassword, verifyPassword } from "./crypto.js";
import { encryptionKey } from "./mfa.js";
import { createAuthorization } from "./authorization.js";
import { createSessionLifecycle } from "./session-lifecycle.js";
import { mountTokenRoutes } from "./token-routes.js";
import { mountPasswordRoutes } from "./password-routes.js";
import { mountOidcRoutes } from "./oidc-routes.js";
import { mountRiskCases } from "./risk-case-routes.js";
import { mountAdmin } from "./admin-routes.js";
import { mountMfaRoutes } from "./mfa-routes.js";
import {
  rolePermissions,
  allPermissions,
} from "./policy.js";
const users = db.collection("users"),
  roles = db.collection("roles"),
  identities = db.collection("externalIdentities"),
  sessions = db.collection("sessionRegistry"),
  refresh = db.collection("refreshTokens"),
  families = db.collection("tokenFamilies"),
  audit = db.collection("securityAuditEvents"),
  resets = db.collection("passwordResetTokens");
const mfaChallenges = db.collection("mfaChallenges"),
  mfaEnrollments = db.collection("mfaEnrollments"),
  mfaAttempts = db.collection("mfaAttempts");
const origin = () => process.env.PUBLIC_ORIGIN || "http://localhost:3128";
const secure = () => origin().startsWith("https:");
const now = () => new Date();
const date = (ms) => new Date(Date.now() + ms);
const cookie = () => ({
  httpOnly: true,
  secure: secure(),
  sameSite: "lax",
  path: "/api/auth",
  maxAge: 604800000,
});
let privateKey, publicKey, sessionSecret, dummyPasswordHash;
const requireText = (v, max = 200) => {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    fail(400, "VALIDATION", "Invalid input");
  return v.trim();
};
const email = (v) => {
  const e = requireText(v).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    fail(400, "VALIDATION", "Invalid email");
  return e;
};
const active = async (id) => users.findOne({ userId: id, status: "Active" });
const permissions = async (u) => [
  ...new Set(
    (await roles.find({ _id: { $in: u.roles } }).toArray()).flatMap(
      (r) => r.permissions,
    ),
  ),
];
async function safeUser(u) {
  const { _id, passwordHash, mfa, authVersion: _version, ...rest } = u;
  return {
    ...rest,
    mfaEnabled: !!mfa,
    id: u.userId,
    permissions: await permissions(u),
    linkedProviders: (
      await identities
        .find({ userId: u.userId }, { projection: { provider: 1, _id: 0 } })
        .toArray()
    )
      .map((i) => i.provider)
      .concat(passwordHash ? ["local"] : []),
  };
}
export async function event(req, eventType, result = "Success", metadata = {}) {
  await audit.insertOne({
    _id: randomUUID(),
    eventType,
    actorUserId: req.user?.userId ?? null,
    provider: req.authMethod ?? null,
    result,
    timestamp: now(),
    metadata: { ipAddress: req.ip, ...metadata },
  });
}
const { auth, deny, has, need, protectBusiness, securityErrorAudit } = createAuthorization({
  db,
  accounts,
  transactions,
  sessions,
  families,
  active,
  permissions,
  event,
  now,
  date,
  getPublicKey: () => publicKey,
});
export { protectBusiness, securityErrorAudit };
const { regen, save, revokeBrowserRefresh, loginSession, loginJwt, access, issueRefresh, revokeUser } = createSessionLifecycle({
  users,
  sessions,
  refresh,
  families,
  mfaChallenges,
  mfaEnrollments,
  now,
  date,
  cookie,
  safeUser,
  event,
  getPrivateKey: () => privateKey,
});
async function credentials(req, provider) {
  req.authMethod = provider;
  const u =
    typeof req.body?.email === "string"
      ? await users.findOne({ email: req.body.email.trim().toLowerCase() })
      : null;
  const valid = await verifyPassword(
    req.body?.password,
    u?.passwordHash ?? dummyPasswordHash,
  );
  if (!valid || u?.status !== "Active") {
    await event(req, "AUTH_LOGIN_FAILURE", "Failure", {
      category: "invalid_credentials",
      attemptedIdentifier:
        typeof req.body?.email === "string"
          ? req.body.email.slice(0, 200)
          : null,
    });
    fail(401, "INVALID_CREDENTIALS", "Invalid credentials");
  }
  return u;
}
export async function initializeSecurity() {
  await prepareUsers(users);
  if (
    process.env.MFA_ENCRYPTION_KEY ||
    (await users.findOne(
      { mfa: { $exists: true } },
      { projection: { _id: 1 } },
    ))
  )
    encryptionKey();
  dummyPasswordHash = await hashPassword(secret());
  for (const [c, key] of [
    [users, { email: 1 }],
    [identities, { provider: 1, providerSubject: 1 }],
  ])
    await c.createIndex(key, { unique: true });
  for (const c of [
    sessions,
    refresh,
    families,
    resets,
    mfaChallenges,
    mfaEnrollments,
    mfaAttempts,
  ])
    await c.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await audit.createIndex({ timestamp: -1 });
  await audit.createIndex({ actorUserId: 1, timestamp: -1 });
  await audit.createIndex({ eventType: 1, timestamp: -1 });
  await sessions.createIndex({ userId: 1, revoked: 1 });
  await families.createIndex({ userId: 1, revoked: 1 });
  await refresh.createIndex({ family: 1 });
  await db
    .collection("risk_cases")
    .createIndex({ assignedUserId: 1, status: 1 });
  await identities.createIndex({ userId: 1, provider: 1 }, { unique: true });
  for (const [name, p] of Object.entries(rolePermissions))
    await roles.updateOne(
      { _id: name },
      { $set: { name, permissions: p, system: true } },
      { upsert: true },
    );
  for (const p of allPermissions)
    await db
      .collection("permissions")
      .updateOne({ _id: p }, { $setOnInsert: { name: p } }, { upsert: true });
  let config = await db.collection("securityConfig").findOne({ _id: "keys" });
  if (!config) {
    const pair = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    await db
      .collection("securityConfig")
      .updateOne(
        { _id: "keys" },
        { $setOnInsert: { ...pair, sessionSecret: secret() } },
        { upsert: true },
      );
    config = await db.collection("securityConfig").findOne({ _id: "keys" });
  }
  privateKey = await importPKCS8(config.privateKey, "RS256");
  publicKey = await importSPKI(config.publicKey, "RS256");
  sessionSecret = config.sessionSecret;
  await db
    .collection("migrations")
    .updateOne(
      { _id: "identity-security-v1" },
      { $setOnInsert: { completedAt: now() } },
      { upsert: true },
    );
  if (process.env.BOOTSTRAP_ADMIN_PASSWORD) {
    const e = email(
      process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@finops.example",
    );
    if (!(await users.findOne({ email: e }, { projection: { _id: 1 } }))) {
      const passwordHash = await hashPassword(
        process.env.BOOTSTRAP_ADMIN_PASSWORD,
      );
      await users.updateOne(
        { email: e },
        {
          $setOnInsert: {
            ...newUserIdentity(),
            email: e,
            firstName: "System",
            lastName: "Administrator",
            passwordHash,
            roles: ["System Administrator"],
            status: "Active",
            createdAt: now(),
            updatedAt: now(),
          },
        },
        { upsert: true },
      );
    }
  }
}
export function mountSecurity(app) {
  app.set("trust proxy", 1);
  app.use(cookieParser());
  app.use(
    session({
      name: "finops.sid",
      secret: sessionSecret,
      store: MongoStore.create({
        client,
        dbName: db.databaseName,
        collectionName: "sessions",
        ttl: 28800,
      }),
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: secure(),
        sameSite: "lax",
        maxAge: 28800000,
      },
    }),
  );
  const r = express.Router();
  app.use("/api/auth", r);
  const { credential: limiter, refresh: refreshLimiter } = createAuthLimiters();
  r.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.get("origin") &&
      req.get("origin") !== origin()
    )
      return deny(req);
    next();
  });
  const beginMfa = mountMfaRoutes(r, {
    users,
    sessions,
    mfaChallenges,
    mfaEnrollments,
    mfaAttempts,
    auth,
    limiter,
    active,
    revokeBrowserRefresh,
    regen,
    save,
    event,
    loginJwt,
    loginSession,
    revokeUser,
    now,
    date,
  });
  for (const [mode, provider] of [
    ["session", "local"],
    ["jwt", "jwt"],
  ]) {
    r.post(`/${mode}/login`, limiter, async (req, res) => {
      const u = await credentials(req, provider);
      if (u.mfa)
        return res.status(202).json(await beginMfa(req, res, u, provider));
      if (provider === "jwt") return loginJwt(req, res, u);
      res.json(await loginSession(req, u, provider, res));
    });
  }
  mountTokenRoutes(r, {
    client,
    refresh,
    families,
    users,
    sessions,
    refreshLimiter,
    auth,
    deny,
    event,
    cookie,
    now,
    safeUser,
    access,
    issueRefresh,
  });
  r.get("/me", auth, async (req, res) =>
    res.json({ user: await safeUser(req.user), csrfToken: req.session.csrf }),
  );
  r.patch("/me", auth, async (req, res) => {
    await users.updateOne(
      { userId: req.user.userId },
      {
        $set: {
          firstName: requireText(req.body.firstName),
          lastName: requireText(req.body.lastName),
          updatedAt: now(),
        },
      },
    );
    res.json({ user: await safeUser(await active(req.user.userId)) });
  });
  r.get("/sessions", auth, async (req, res) =>
    res.json({
      data: [
        ...(await sessions
          .find({
            userId: req.user.userId,
            revoked: false,
            expiresAt: { $gt: now() },
            lastActivity: { $gt: date(-1800000) },
          })
          .toArray()),
        ...(
          await families
            .find({
              userId: req.user.userId,
              revoked: false,
              expiresAt: { $gt: now() },
            })
            .toArray()
        ).map((x) => ({ ...x, provider: "jwt" })),
      ].map((x) => ({ ...x, current: x._id === req.authId })),
    }),
  );
  r.delete("/sessions/:id", auth, async (req, res) => {
    let matched = 0;
    for (const c of [sessions, families])
      matched += (
        await c.updateOne(
          { _id: req.params.id, userId: req.user.userId },
          { $set: { revoked: true } },
        )
      ).matchedCount;
    if (!matched) return deny(req, 404);
    await event(req, "AUTH_SESSION_REVOKED", "Success", {
      sessionId: req.params.id,
    });
    res.sendStatus(204);
  });
  r.get("/history", auth, async (req, res) =>
    res.json({
      data: await audit
        .find({ actorUserId: req.user.userId })
        .sort({ timestamp: -1 })
        .limit(100)
        .toArray(),
    }),
  );
  mountPasswordRoutes(r, {
    users,
    resets,
    client,
    auth,
    limiter,
    deny,
    event,
    revokeUser,
    requireText,
    active,
    now,
    date,
    origin,
  });
  mountOidcRoutes(r, {
    identities,
    sessions,
    active,
    auth,
    limiter,
    event,
    save,
    loginSession,
    beginMfa,
    origin,
    now,
    date,
  });
  mountAdmin(app, {
    db,
    users,
    roles,
    identities,
    resets,
    audit,
    auth,
    need,
    safeUser,
    requireText,
    email,
    now,
    date,
    origin,
    event,
    revokeUser,
  });
  mountRiskCases(app, {
    db,
    auth,
    need,
    has,
    deny,
    active,
    requireText,
    event,
    now,
  });
}
