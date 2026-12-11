import nodemailer from "nodemailer";
import express from "express";
import session from "express-session";
import MongoStore from "connect-mongo";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import {
  SignJWT,
  jwtVerify,
  createRemoteJWKSet,
  importPKCS8,
  importSPKI,
} from "jose";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { db, client, accounts, transactions } from "../db.js";
import { fail } from "../domain.js";
import { secret, digest, hashPassword, verifyPassword } from "./crypto.js";
import { encryptionKey, authVersion, validAuthVersion } from "./mfa.js";
import { mountMfaRoutes } from "./mfa-routes.js";
import {
  rolePermissions,
  allPermissions,
  reviewerRoles,
  stagePermission,
  allowedStage,
  editablePermission,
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
const active = async (id) => users.findOne({ _id: id, status: "Active" });
const permissions = async (u) => [
  ...new Set(
    (await roles.find({ _id: { $in: u.roles } }).toArray()).flatMap(
      (r) => r.permissions,
    ),
  ),
];
async function safeUser(u) {
  const { passwordHash, mfa, authVersion: _version, ...rest } = u;
  return {
    ...rest,
    mfaEnabled: !!mfa,
    id: u._id,
    permissions: await permissions(u),
    linkedProviders: (
      await identities
        .find({ userId: u._id }, { projection: { provider: 1, _id: 0 } })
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
    actorUserId: req.user?._id ?? null,
    provider: req.authMethod ?? null,
    result,
    timestamp: now(),
    metadata: { ipAddress: req.ip, ...metadata },
  });
}
async function deny(req, status = 403) {
  req.securityDenialLogged = true;
  await event(req, "AUTH_ACCESS_DENIED", "Failure", {
    resource: req.path,
    action: req.method,
  });
  fail(
    status,
    status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN",
    status === 401 ? "Authentication required" : "Access denied",
  );
}
const has = (req, p) => req.permissions?.includes(p);
const need = (p) => async (req, res, next) => {
  if (!has(req, p)) return deny(req);
  return next();
};
const auth = async (req, res, next) => {
  let userId, registry;
  const bearer = req.get("authorization");
  if (bearer) {
    try {
      if (!bearer.startsWith("Bearer ")) return deny(req, 401);
      const { payload } = await jwtVerify(
        bearer.replace(/^Bearer /, ""),
        publicKey,
        {
          issuer: "finops",
          audience: "finops-api",
          algorithms: ["RS256"],
          requiredClaims: ["sub", "sid", "exp", "iat"],
        },
      );
      if (typeof payload.sub !== "string" || typeof payload.sid !== "string")
        return deny(req, 401);
      if (
        !(registry = await families.findOne({
          _id: payload.sid,
          userId: payload.sub,
          revoked: false,
          expiresAt: { $gt: now() },
        }))
      )
        return deny(req, 401);
      userId = payload.sub;
      req.authMethod = "jwt";
      req.authId = payload.sid;
      await families.updateOne(
        { _id: payload.sid, revoked: false },
        { $set: { lastActivity: now() } },
      );
    } catch {
      return deny(req, 401);
    }
  } else if (req.session?.userId) {
    const id = digest(req.sessionID);
    const row = await sessions.findOne({
      _id: id,
      revoked: false,
      expiresAt: { $gt: now() },
      lastActivity: { $gt: date(-1800000) },
    });
    if (!row) return deny(req, 401);
    registry = row;
    userId = row.userId;
    req.authId = id;
    req.authMethod = row.provider;
    await sessions.updateOne(
      { _id: id, revoked: false },
      { $set: { lastActivity: now() } },
    );
  } else return deny(req, 401);
  req.user = await active(userId);
  if (!req.user || !validAuthVersion(req.user, registry)) return deny(req, 401);
  req.authCreatedAt = registry.createdAt;
  req.permissions = await permissions(req.user);
  if (
    !bearer &&
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.get("x-csrf-token") !== req.session.csrf
  )
    return deny(req);
  return next();
};
const regen = (req) =>
  new Promise((resolve, reject) =>
    req.session.regenerate((e) => (e ? reject(e) : resolve())),
  );
const save = (req) =>
  new Promise((resolve, reject) =>
    req.session.save((e) => (e ? reject(e) : resolve())),
  );
async function revokeBrowserRefresh(req, res, clear = true) {
  const t = req.cookies?.["finops.refresh"];
  if (t) {
    const row = await refresh.findOne({ _id: digest(t) });
    if (row)
      await families.updateOne(
        { _id: row.family },
        { $set: { revoked: true } },
      );
  }
  if (clear && t)
    res.clearCookie("finops.refresh", { ...cookie(), maxAge: undefined });
}
async function loginSession(req, u, provider, res, mfaVerified = false) {
  if (u.mfa && !mfaVerified)
    fail(401, "MFA_REQUIRED", "Two-factor authentication required");
  await revokeBrowserRefresh(req, res);
  if (req.session?.userId)
    await sessions.updateOne(
      { _id: digest(req.sessionID) },
      { $set: { revoked: true } },
    );
  await regen(req);
  req.session.userId = u._id;
  req.session.csrf = secret();
  await sessions.insertOne({
    _id: digest(req.sessionID),
    userId: u._id,
    provider,
    authVersion: authVersion(u),
    mfaVerified,
    createdAt: now(),
    lastActivity: now(),
    expiresAt: date(28800000),
    revoked: false,
    device: req.get("user-agent") || "",
  });
  await save(req);
  await logged(req, u, provider);
  return { user: await safeUser(u), csrfToken: req.session.csrf };
}
async function logged(req, u, provider) {
  req.user = u;
  req.authMethod = provider;
  u.lastLoginAt = now();
  await users.updateOne(
    { _id: u._id },
    { $set: { lastLoginAt: u.lastLoginAt } },
  );
  await event(req, "AUTH_LOGIN_SUCCESS");
}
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
async function access(u, sid) {
  return new SignJWT({ sid })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer("finops")
    .setAudience("finops-api")
    .setSubject(u._id)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(privateKey);
}
async function issueRefresh(userId, family, expiresAt, opts = {}) {
  const token = secret();
  await refresh.insertOne(
    { _id: digest(token), userId, family, expiresAt, used: false },
    opts,
  );
  return token;
}
async function revokeUser(id, rotate = true) {
  if (rotate)
    await users.updateOne({ _id: id }, { $set: { authVersion: randomUUID() } });
  await Promise.all([
    mfaChallenges.deleteMany({ userId: id }),
    mfaEnrollments.deleteOne({ _id: id }),
    sessions.updateMany({ userId: id }, { $set: { revoked: true } }),
    families.updateMany({ userId: id }, { $set: { revoked: true } }),
  ]);
}
export async function initializeSecurity() {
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
            _id: randomUUID(),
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
function providerConfig(p) {
  if (p === "google")
    return {
      issuer: "https://accounts.google.com",
      authorize: "https://accounts.google.com/o/oauth2/v2/auth",
      token: "https://oauth2.googleapis.com/token",
      jwks: "https://www.googleapis.com/oauth2/v3/certs",
      id: process.env.GOOGLE_CLIENT_ID,
      secret: process.env.GOOGLE_CLIENT_SECRET,
    };
  const external =
      (process.env.KEYCLOAK_PUBLIC_URL || "http://localhost:8081") +
      "/realms/finops-enterprise",
    internal =
      (process.env.KEYCLOAK_INTERNAL_URL || "http://keycloak:8080") +
      "/realms/finops-enterprise";
  return {
    issuer: external,
    authorize: external + "/protocol/openid-connect/auth",
    token: internal + "/protocol/openid-connect/token",
    jwks: internal + "/protocol/openid-connect/certs",
    id: "finops-web",
    secret: process.env.KEYCLOAK_CLIENT_SECRET,
  };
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
  const limiter = rateLimit({
    windowMs: 60000,
    limit: 15,
    standardHeaders: true,
    legacyHeaders: false,
  });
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
  async function loginJwt(req, res, u, mfaVerified = false) {
    if (u.mfa && !mfaVerified)
      fail(401, "MFA_REQUIRED", "Two-factor authentication required");
    const sid = randomUUID(),
      expiresAt = date(604800000);
    await revokeBrowserRefresh(req, res, false);
    if (req.session?.userId) {
      await sessions.updateOne(
        { _id: digest(req.sessionID) },
        { $set: { revoked: true } },
      );
      await regen(req);
      res.clearCookie("finops.sid", { path: "/" });
    }
    await families.insertOne({
      _id: sid,
      userId: u._id,
      authVersion: authVersion(u),
      mfaVerified,
      expiresAt,
      revoked: false,
      createdAt: now(),
      lastActivity: now(),
      device: req.get("user-agent") || "",
    });
    const t = await issueRefresh(u._id, sid, expiresAt);
    await logged(req, u, "jwt");
    res.cookie("finops.refresh", t, cookie()).json({
      accessToken: await access(u, sid),
      expiresIn: 900,
      tokenType: "Bearer",
      user: await safeUser(u),
    });
  }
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
  r.post("/jwt/refresh", limiter, async (req, res) => {
    const t = req.cookies["finops.refresh"];
    if (!t) fail(401, "INVALID_REFRESH", "Invalid refresh token");
    let output;
    const s = client.startSession();
    try {
      await s.withTransaction(async () => {
        output = null;
        const row = await refresh.findOne({ _id: digest(t) }, { session: s });
        if (!row) return;
        const family = await families.findOne(
          { _id: row.family, revoked: false, expiresAt: { $gt: now() } },
          { session: s },
        );
        if (!family) return;
        if (row.used) {
          await families.updateOne(
            { _id: row.family },
            { $set: { revoked: true } },
            { session: s },
          );
          output = { reuse: true };
          return;
        }
        const u = await users.findOne(
          { _id: row.userId, status: "Active" },
          { session: s },
        );
        if (!u || !validAuthVersion(u, family)) return;
        await refresh.updateOne(
          { _id: row._id, used: false },
          { $set: { used: true } },
          { session: s },
        );
        output = {
          u,
          sid: row.family,
          token: await issueRefresh(u._id, row.family, row.expiresAt, {
            session: s,
          }),
        };
      });
    } finally {
      await s.endSession();
    }
    if (!output?.token) {
      await event(req, "AUTH_REFRESH_FAILURE", "Failure", {
        reuse: !!output?.reuse,
      });
      fail(401, "INVALID_REFRESH", "Invalid refresh token");
    }
    res.cookie("finops.refresh", output.token, cookie()).json({
      accessToken: await access(output.u, output.sid),
      expiresIn: 900,
      user: await safeUser(output.u),
    });
  });
  r.post("/jwt/logout", async (req, res) => {
    const t = req.cookies["finops.refresh"];
    if (t) {
      const row = await refresh.findOne({ _id: digest(t) });
      if (row) {
        await families.updateOne(
          { _id: row.family },
          { $set: { revoked: true } },
        );
        req.user = await users.findOne({ _id: row.userId });
        req.authMethod = "jwt";
        await event(req, "AUTH_LOGOUT");
      }
    }
    res
      .clearCookie("finops.refresh", { ...cookie(), maxAge: undefined })
      .sendStatus(204);
  });
  r.post("/session/logout", auth, async (req, res) => {
    if (req.authMethod === "jwt") return deny(req);
    await sessions.updateOne({ _id: req.authId }, { $set: { revoked: true } });
    await event(req, "AUTH_LOGOUT");
    await new Promise((ok, no) =>
      req.session.destroy((e) => (e ? no(e) : ok())),
    );
    res.clearCookie("finops.sid", { path: "/" }).sendStatus(204);
  });
  r.get("/me", auth, async (req, res) =>
    res.json({ user: await safeUser(req.user), csrfToken: req.session.csrf }),
  );
  r.patch("/me", auth, async (req, res) => {
    await users.updateOne(
      { _id: req.user._id },
      {
        $set: {
          firstName: requireText(req.body.firstName),
          lastName: requireText(req.body.lastName),
          updatedAt: now(),
        },
      },
    );
    res.json({ user: await safeUser(await active(req.user._id)) });
  });
  r.get("/sessions", auth, async (req, res) =>
    res.json({
      data: [
        ...(await sessions
          .find({
            userId: req.user._id,
            revoked: false,
            expiresAt: { $gt: now() },
            lastActivity: { $gt: date(-1800000) },
          })
          .toArray()),
        ...(
          await families
            .find({
              userId: req.user._id,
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
          { _id: req.params.id, userId: req.user._id },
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
        .find({ actorUserId: req.user._id })
        .sort({ timestamp: -1 })
        .limit(100)
        .toArray(),
    }),
  );
  r.post("/password/change", auth, limiter, async (req, res) => {
    if (
      !(await verifyPassword(req.body.currentPassword, req.user.passwordHash))
    ) {
      await event(req, "AUTH_PASSWORD_CHANGE", "Failure");
      return deny(req);
    }
    await users.updateOne(
      { _id: req.user._id },
      {
        $set: {
          passwordHash: await hashPassword(req.body.password),
          authVersion: randomUUID(),
          updatedAt: now(),
        },
      },
    );
    await revokeUser(req.user._id, false);
    await event(req, "AUTH_PASSWORD_CHANGE");
    res.sendStatus(204);
  });
  r.post("/password/forgot", limiter, async (req, res) => {
    const u =
      typeof req.body.email === "string"
        ? await users.findOne({
            email: req.body.email.toLowerCase(),
            status: "Active",
          })
        : null;
    if (u) {
      const token = secret();
      await resets.insertOne({
        _id: digest(token),
        userId: u._id,
        kind: "reset",
        expiresAt: date(1800000),
      });
      if (process.env.SMTP_URL && process.env.SMTP_FROM) {
        try {
          await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
            from: process.env.SMTP_FROM,
            to: u.email,
            subject: "FinOps password reset",
            text:
              "Reset your password: " +
              origin() +
              "/?reset=" +
              encodeURIComponent(token),
          });
        } catch {
          await event(req, "AUTH_RESET_DELIVERY_FAILURE", "Failure");
        }
      } else
        await event(req, "AUTH_RESET_DELIVERY_FAILURE", "Failure", {
          category: "smtp_not_configured",
        });
    }
    res.json({ message: "If eligible, reset instructions will be delivered." });
  });
  async function redeem(req, res, kind) {
    const token = requireText(req.body.token),
      passwordHash = await hashPassword(req.body.password);
    const s = client.startSession();
    let uid;
    try {
      await s.withTransaction(async () => {
        const row = await resets.findOneAndDelete(
          { _id: digest(token), kind, expiresAt: { $gt: now() } },
          { session: s },
        );
        if (!row) fail(400, "INVALID_TOKEN", "Invalid or expired token");
        const update = await users.updateOne(
          { _id: row.userId, status: kind === "invite" ? "Pending" : "Active" },
          {
            $set: {
              passwordHash,
              status: "Active",
              authVersion: randomUUID(),
              updatedAt: now(),
            },
          },
          { session: s },
        );
        if (!update.matchedCount)
          fail(400, "INVALID_TOKEN", "Invalid or expired token");
        uid = row.userId;
        await resets.deleteMany({ userId: uid, kind }, { session: s });
      });
    } finally {
      await s.endSession();
    }
    await revokeUser(uid, false);
    req.user = await active(uid);
    await event(
      req,
      kind === "invite" ? "AUTH_INVITATION_ACCEPTED" : "AUTH_PASSWORD_RESET",
    );
    res.sendStatus(204);
  }
  r.post("/password/reset", limiter, async (req, res) => {
    try {
      await redeem(req, res, "reset");
    } catch (e) {
      await event(req, "AUTH_PASSWORD_RESET", "Failure");
      throw e;
    }
  });
  r.post("/invitation/accept", limiter, (req, res) =>
    redeem(req, res, "invite"),
  );
  for (const p of ["keycloak", "google"]) {
    async function start(req, res, link) {
      const c = providerConfig(p);
      if (!c.id || !c.secret)
        fail(503, "PROVIDER_UNCONFIGURED", "Provider not configured");
      const state = secret(),
        nonce = secret(),
        verifier = secret();
      req.session.oidc = {
        p,
        state,
        nonce,
        verifier,
        linkUser: link ? req.user._id : null,
        expires: Date.now() + 300000,
      };
      await save(req);
      const params = new URLSearchParams({
        client_id: c.id,
        redirect_uri: origin() + "/api/auth/" + p + "/callback",
        response_type: "code",
        scope: "openid email profile",
        state,
        nonce,
        code_challenge: Buffer.from(digest(verifier), "hex").toString(
          "base64url",
        ),
        code_challenge_method: "S256",
      });
      if (link) res.json({ url: c.authorize + "?" + params });
      else res.redirect(c.authorize + "?" + params);
    }
    r.get("/" + p, limiter, (req, res) => start(req, res, false));
    r.post("/" + p + "/link", auth, limiter, async (req, res) => {
      if (req.authMethod === "jwt")
        fail(400, "SESSION_REQUIRED", "Use session login to link identities");
      await start(req, res, true);
    });
    r.get("/" + p + "/callback", limiter, async (req, res) => {
      req.authMethod = p;
      try {
        const flow = req.session.oidc;
        delete req.session.oidc;
        await save(req);
        if (
          !flow ||
          flow.p !== p ||
          flow.state !== req.query.state ||
          flow.expires < Date.now() ||
          typeof req.query.code !== "string"
        )
          throw Error("Invalid callback");
        const c = providerConfig(p);
        const response = await fetch(c.token, {
          method: "POST",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: req.query.code,
            client_id: c.id,
            client_secret: c.secret,
            redirect_uri: origin() + "/api/auth/" + p + "/callback",
            code_verifier: flow.verifier,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw Error("Provider rejected request");
        const token = await response.json();
        const { payload } = await jwtVerify(
          token.id_token,
          createRemoteJWKSet(new URL(c.jwks)),
          {
            issuer: c.issuer,
            audience: c.id,
            algorithms: ["RS256"],
            requiredClaims: ["sub", "exp", "iat", "nonce"],
          },
        );
        if (
          payload.nonce !== flow.nonce ||
          typeof payload.sub !== "string" ||
          (payload.azp && payload.azp !== c.id)
        )
          throw Error("Invalid claims");
        let identity = await identities.findOne({
          provider: p,
          providerSubject: payload.sub,
        });
        if (flow.linkUser) {
          const registry = await sessions.findOne({
            _id: digest(req.sessionID),
            userId: flow.linkUser,
            revoked: false,
            expiresAt: { $gt: now() },
            lastActivity: { $gt: date(-1800000) },
          });
          if (
            !registry ||
            req.session.userId !== flow.linkUser ||
            !(await active(flow.linkUser).then(
              (u) => u && validAuthVersion(u, registry),
            )) ||
            (identity && identity.userId !== flow.linkUser)
          )
            throw Error("Link denied");
          if (!identity)
            await identities.insertOne({
              _id: randomUUID(),
              provider: p,
              providerSubject: payload.sub,
              userId: flow.linkUser,
              linkedAt: now(),
            });
          identity = { userId: flow.linkUser };
          req.user = await active(flow.linkUser);
          await event(req, "AUTH_IDENTITY_LINKED");
        }
        const u = identity && (await active(identity.userId));
        if (!u) throw Error("Unknown or disabled identity");
        if (u.mfa) {
          await beginMfa(req, res, u, p, true);
          return res.redirect("/?mfa=1");
        }
        await loginSession(req, u, p, res);
        res.redirect("/");
      } catch {
        await event(req, "AUTH_LOGIN_FAILURE", "Failure", {
          category: "oidc_callback",
        });
        res.redirect("/?authError=provider");
      }
    });
  }
  r.delete("/identities/:provider", auth, async (req, res) => {
    if (!req.user.passwordHash)
      fail(409, "LAST_CREDENTIAL", "Set a local password before unlinking");
    await identities.deleteOne({
      userId: req.user._id,
      provider: req.params.provider,
    });
    await event(req, "AUTH_IDENTITY_UNLINKED", "Success", {
      provider: req.params.provider,
    });
    res.sendStatus(204);
  });
  mountAdmin(app);
  mountRiskCases(app);
}
function mountAdmin(app) {
  const r = express.Router();
  app.use("/api", r);
  r.use(["/users", "/roles", "/permissions", "/security"], auth);
  r.use("/users", (req, res, next) =>
    need(
      req.method === "GET"
        ? "users.read"
        : req.method === "POST"
          ? "users.create"
          : req.path.endsWith("/status")
            ? "users.status"
            : req.path.endsWith("/roles")
              ? "users.roles"
              : "users.update",
    )(req, res, next),
  );
  r.use("/roles", (req, res, next) =>
    need(
      req.method === "GET"
        ? "roles.read"
        : req.method === "POST"
          ? "roles.create"
          : req.path.endsWith("/permissions")
            ? "permissions.assign"
            : "roles.update",
    )(req, res, next),
  );
  r.use("/permissions", need("permissions.read"));
  r.use("/security", need("audit.read"));
  const getUser = async (id) => {
    const u = await users.findOne({ _id: id });
    if (!u) fail(404, "NOT_FOUND", "User not found");
    return u;
  };
  const validRoles = async (v) => {
    if (
      !Array.isArray(v) ||
      !v.length ||
      v.some((x) => typeof x !== "string") ||
      (await roles.countDocuments({ _id: { $in: [...new Set(v)] } })) !==
        new Set(v).size
    )
      fail(400, "VALIDATION", "Invalid roles");
    if (v.includes("Customer") && v.length !== 1)
      fail(400, "VALIDATION", "Customer role must be isolated");
    return [...new Set(v)];
  };
  r.get("/users", async (req, res) => {
    const data = await users.find().sort({ email: 1 }).limit(500).toArray();
    res.json({ data: await Promise.all(data.map(safeUser)) });
  });
  r.get("/users/:id", async (req, res) =>
    res.json({ data: await safeUser(await getUser(req.params.id)) }),
  );
  r.post("/users", async (req, res) => {
    const b = req.body,
      assigned = await validRoles(b.roles);
    const u = {
      _id: randomUUID(),
      email: email(b.email),
      firstName: requireText(b.firstName),
      lastName: requireText(b.lastName),
      roles: assigned,
      status: b.password ? "Active" : "Pending",
      createdAt: now(),
      updatedAt: now(),
      lastLoginAt: null,
    };
    if (assigned.includes("Customer")) {
      u.customerId = requireText(b.customerId);
      if (!(await db.collection("clients").findOne({ clientId: u.customerId })))
        fail(400, "VALIDATION", "Unknown customer");
    }
    if (b.password) u.passwordHash = await hashPassword(b.password);
    await users.insertOne(u);
    let invitationToken;
    if (!b.password) {
      invitationToken = secret();
      await resets.insertOne({
        _id: digest(invitationToken),
        userId: u._id,
        kind: "invite",
        expiresAt: date(86400000),
      });
      if (process.env.SMTP_URL && process.env.SMTP_FROM) {
        try {
          await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
            from: process.env.SMTP_FROM,
            to: u.email,
            subject: "FinOps account invitation",
            text:
              "Activate your account: " +
              origin() +
              "/?invite=" +
              encodeURIComponent(invitationToken),
          });
        } catch {
          await event(req, "AUTH_INVITATION_DELIVERY_FAILURE", "Failure", {
            userId: u._id,
          });
        }
      }
    }
    await event(req, "AUTH_USER_CREATED", "Success", { userId: u._id });
    res.status(201).json({ data: await safeUser(u), invitationToken });
  });
  r.patch("/users/:id", async (req, res) => {
    const u = await getUser(req.params.id);
    await users.updateOne(
      { _id: u._id },
      {
        $set: {
          firstName: requireText(req.body.firstName),
          lastName: requireText(req.body.lastName),
          ...(req.body.email !== undefined
            ? { email: email(req.body.email) }
            : {}),
          updatedAt: now(),
        },
      },
    );
    await event(req, "AUTH_USER_UPDATED", "Success", { userId: u._id });
    res.json({ data: await safeUser(await getUser(u._id)) });
  });
  r.patch("/users/:id/status", async (req, res) => {
    const u = await getUser(req.params.id),
      status = req.body.status;
    if (
      !["Active", "Suspended", "Disabled", "Pending"].includes(status) ||
      u._id === req.user._id
    )
      fail(400, "VALIDATION", "Invalid status or self-modification");
    if (
      status === "Active" &&
      !u.passwordHash &&
      !(await identities.countDocuments({ userId: u._id }))
    )
      fail(400, "VALIDATION", "User has no credentials");
    await users.updateOne(
      { _id: u._id },
      { $set: { status, updatedAt: now() } },
    );
    if (status !== "Active") await revokeUser(u._id);
    await event(req, "AUTH_USER_STATUS", "Success", {
      userId: u._id,
      old: u.status,
      status,
    });
    res.json({ data: await safeUser(await getUser(u._id)) });
  });
  r.put("/users/:id/roles", async (req, res) => {
    const u = await getUser(req.params.id),
      assigned = await validRoles(req.body.roles);
    if (
      u._id === req.user._id ||
      assigned.includes("Customer") !== u.roles.includes("Customer")
    )
      fail(
        400,
        "VALIDATION",
        "Cannot change own roles or customer identity type",
      );
    await users.updateOne(
      { _id: u._id },
      { $set: { roles: assigned, updatedAt: now() } },
    );
    await event(req, "AUTH_ROLE_ASSIGNMENT", "Success", {
      userId: u._id,
      old: u.roles,
      roles: assigned,
    });
    res.json({ data: await safeUser(await getUser(u._id)) });
  });
  r.get("/roles", async (req, res) =>
    res.json({ data: await roles.find().toArray() }),
  );
  r.get("/permissions", async (req, res) =>
    res.json({ data: await db.collection("permissions").find().toArray() }),
  );
  r.get("/roles/:id", async (req, res) => {
    const role = await roles.findOne({ _id: req.params.id });
    if (!role) fail(404, "NOT_FOUND", "Role not found");
    res.json({ data: role });
  });
  function validatePermissions(p) {
    if (!Array.isArray(p) || p.some((x) => !editablePermission(x)))
      fail(
        400,
        "VALIDATION",
        "Reserved permissions cannot be assigned to custom roles",
      );
    return [...new Set(p)];
  }
  r.post("/roles", async (req, res) => {
    const name = requireText(req.body.name),
      p = validatePermissions(req.body.permissions);
    await roles.insertOne({ _id: name, name, permissions: p, system: false });
    await event(req, "AUTH_PERMISSION_MODIFICATION", "Success", {
      role: name,
      permissions: p,
    });
    res.status(201).json({ data: { name, permissions: p } });
  });
  async function editRole(req, res) {
    const role = await roles.findOne({ _id: req.params.id });
    if (!role) fail(404, "NOT_FOUND", "Role not found");
    if (role.system)
      fail(403, "FORBIDDEN", "Mandatory role permissions are fixed");
    const p = validatePermissions(req.body.permissions);
    await roles.updateOne({ _id: role._id }, { $set: { permissions: p } });
    await event(req, "AUTH_PERMISSION_MODIFICATION", "Success", {
      role: role._id,
      old: role.permissions,
      permissions: p,
    });
    res.json({ data: { ...role, permissions: p } });
  }
  r.patch("/roles/:id", editRole);
  r.put("/roles/:id/permissions", editRole);
  r.get("/security/audit", async (req, res) => {
    const f = {};
    for (const k of ["eventType", "result", "provider", "actorUserId"])
      if (typeof req.query[k] === "string" && req.query[k]) f[k] = req.query[k];
    res.json({
      data: await audit.find(f).sort({ timestamp: -1 }).limit(500).toArray(),
    });
  });
  r.get("/security/audit/:id", async (req, res) => {
    const row = await audit.findOne({ _id: req.params.id });
    if (!row) fail(404, "NOT_FOUND", "Event not found");
    res.json({ data: row });
  });
}
// Protect all legacy routes by default; ownership is enforced in their database queries.
export async function protectBusiness(req, res, next) {
  if (req.path === "/health" && req.method === "GET") return next();
  return auth(req, res, async () => {
    const path = req.path,
      method = req.method,
      read = method === "GET",
      own = req.user.roles.includes("Customer");
    req.customerId = own ? req.user.customerId : null;
    if (own && !req.customerId) return deny(req);
    if (path === "/metadata" && read) return next();
    if (path.startsWith("/reports/")) {
      const m = path.match(
        /^\/reports\/(overview|financial|transactions|clients|risk|approvals|integrations)(?:\/export)?$/,
      );
      if (
        !read ||
        !m ||
        (own && !["overview", "financial", "transactions"].includes(m[1])) ||
        !has(req, "reports." + m[1])
      )
        return deny(req);
      return next();
    }
    if (path.startsWith("/integrations/")) {
      if (own) return deny(req);
      const permission =
        path === "/integrations/configuration"
          ? "integrations.configure"
          : path === "/integrations/test"
            ? "integrations.test"
            : path.startsWith("/integrations/verify-")
              ? "integrations.verify"
              : read
                ? "integrations.read"
                : null;
      if (!permission || !has(req, permission)) return deny(req);
      return next();
    }

    if (
      path === "/workflow-actors" &&
      read &&
      !own &&
      has(req, "approvals.read")
    )
      return res.json({
        data: [
          {
            actorId: req.user._id,
            name: req.user.firstName + " " + req.user.lastName,
            role: req.user.roles[0],
          },
        ],
      });
    if (own) {
      const m = path.match(/^\/(accounts|transactions)(?:\/([^/]+))?$/);
      if (!m) return deny(req);
      const [_, type, id] = m;
      const ids = (
        await accounts
          .find({ clientId: req.customerId }, { projection: { accountId: 1 } })
          .toArray()
      ).map((a) => a.accountId);
      req.ownedAccountIds = ids;
      if (read) {
        if (!has(req, type + ".own.read")) return deny(req);
        if (id) {
          const q =
            type === "accounts"
              ? { accountId: id, clientId: req.customerId }
              : {
                  transactionId: id,
                  $or: [
                    { sourceAccountId: { $in: ids } },
                    { destinationAccountId: { $in: ids } },
                  ],
                };
          if (
            !(await (type === "accounts" ? accounts : transactions).findOne(q))
          )
            return deny(req, 404);
        }
        return next();
      }
      if (
        method === "POST" &&
        type === "transactions" &&
        !id &&
        has(req, "transactions.own.create") &&
        ids.includes(req.body.sourceAccountId)
      )
        return next();
      return deny(req);
    }
    let permission;
    if (path.startsWith("/dashboard")) permission = "dashboard.read";
    else if (path.startsWith("/clients") && !read)
      permission = method === "POST" ? "clients.create" : "clients.update";
    else if (path.startsWith("/accounts") && !read)
      permission = "accounts.create";
    else if (path.endsWith("/process") && method === "POST")
      permission = "transactions.process";
    else if (path.startsWith("/risk-policies") && !read) {
      permission = path.endsWith("/activate")
        ? "risk.policies.activate"
        : method === "POST"
          ? "risk.policies.create"
          : "risk.policies.update";
      req.body = { ...req.body, actorId: req.user._id };
    } else if (
      /^\/approval-workflows\/[^/]+\/(decisions|escalate)$/.test(path) &&
      method === "POST"
    ) {
      const w = await db
        .collection("approval_workflows")
        .findOne({ workflowId: path.split("/")[2] });
      if (!w) fail(404, "NOT_FOUND", "Workflow not found");
      const t = await transactions.findOne({ transactionId: w.transactionId });
      const key = req.get("Idempotency-Key") ?? req.body?.idempotencyKey;
      const previous =
        typeof key === "string"
          ? await db.collection("approval_decisions").findOne({
              workflowId: w.workflowId,
              idempotencyKey: key,
              actorId: req.user._id,
            })
          : null;
      const stageNo = previous?.stageNumber ?? w.currentStage;
      const stage = w.requiredStages.find((s) => s.stageNumber === stageNo);
      const expected = stagePermission(t?.riskLevel, stageNo);
      if (
        (path.endsWith("/escalate") || req.body?.decision === "Escalated") &&
        !has(req, "approvals.escalate")
      )
        return deny(req);
      if (
        !expected ||
        !has(req, expected) ||
        !allowedStage(req.user.roles, t.riskLevel, stageNo) ||
        !req.user.roles.some((r) => reviewerRoles[r] === stage?.requiredRole)
      )
        return deny(req);
      req.body = { ...req.body, actorId: req.user._id };
      return next();
    } else if (read && /^\/(clients|accounts|transactions)(?:\/|$)/.test(path))
      permission = path.split("/")[1] + ".read";
    else if (read && path.startsWith("/risk-policies"))
      permission = "risk.policies.read";
    else if (
      read &&
      (path.startsWith("/risk-assessments") || path === "/risk/dashboard")
    )
      permission = "risk.assessments.read";
    else if (
      read &&
      (path.startsWith("/approval-workflows") || path.startsWith("/approvals/"))
    )
      permission = "approvals.read";
    else return deny(req);
    if (!has(req, permission)) return deny(req);
    next();
  });
}

export async function securityErrorAudit(e, req, res, next) {
  if (
    !req.securityDenialLogged &&
    (e.status === 401 ||
      e.status === 403 ||
      ["ACTOR_ALREADY_REVIEWED", "ROLE_MISMATCH", "INVALID_ACTOR"].includes(
        e.code,
      ))
  ) {
    try {
      await event(req, "AUTH_ACCESS_DENIED", "Failure", {
        resource: req.path,
        action: req.method,
        category: e.code || "authorization",
      });
    } catch {
      return next(
        Object.assign(new Error("Audit unavailable"), { status: 503 }),
      );
    }
  }
  next(e);
}
function mountRiskCases(app) {
  const cases = db.collection("risk_cases"),
    router = express.Router();
  app.use("/api/risk-cases", router);
  router.use(auth);
  const assignedFilter = (req) =>
    has(req, "risk.cases.assign")
      ? {}
      : has(req, "risk.cases.manage")
        ? { assignedUserId: req.user._id }
        : null;
  router.get("/", async (req, res) => {
    const f = assignedFilter(req);
    if (!f) return deny(req);
    res.json({
      data: await cases.find(f).sort({ updatedAt: -1 }).limit(500).toArray(),
    });
  });
  router.post("/", need("risk.cases.assign"), async (req, res) => {
    const assessmentId = requireText(req.body.assessmentId),
      assignee = requireText(req.body.assignedUserId);
    if (!(await db.collection("risk_assessments").findOne({ assessmentId })))
      fail(404, "NOT_FOUND", "Assessment not found");
    const u = await active(assignee);
    if (!u?.roles.includes("Risk Analyst"))
      fail(400, "VALIDATION", "Assign an active Risk Analyst");
    const record = {
      _id: randomUUID(),
      assessmentId,
      assignedUserId: assignee,
      status: "Open",
      title: requireText(req.body.title),
      notes: "",
      createdAt: now(),
      updatedAt: now(),
    };
    await cases.insertOne(record);
    await event(req, "RISK_CASE_ASSIGNED", "Success", {
      caseId: record._id,
      assignee,
    });
    res.status(201).json({ data: record });
  });
  router.patch("/:id", async (req, res) => {
    if (!has(req, "risk.cases.manage")) return deny(req);
    const status = req.body.status;
    if (!["Open", "Investigating", "Resolved"].includes(status))
      fail(400, "VALIDATION", "Invalid case status");
    const record = await cases.findOneAndUpdate(
      { _id: req.params.id, assignedUserId: req.user._id },
      {
        $set: {
          status,
          notes:
            typeof req.body.notes === "string"
              ? req.body.notes.slice(0, 4000)
              : "",
          updatedAt: now(),
        },
      },
      { returnDocument: "after" },
    );
    if (!record) return deny(req, 404);
    await event(req, "RISK_CASE_UPDATED", "Success", {
      caseId: record._id,
      status,
    });
    res.json({ data: record });
  });
}
