import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { fail } from "../domain/errors.js";
import { digest, secret } from "./crypto.js";
import { authVersion } from "./mfa.js";

export function createSessionLifecycle({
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
  getPrivateKey,
}) {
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
    if (u.mfaRequired && !u.mfa) fail(403,"MFA_ENROLLMENT_REQUIRED","Contact your administrator to recover required MFA enrollment");
    if (u.mfa && !mfaVerified)
      fail(401, "MFA_REQUIRED", "Two-factor authentication required");
    await revokeBrowserRefresh(req, res);
    if (req.session?.userId)
      await sessions.updateOne(
        { _id: digest(req.sessionID) },
        { $set: { revoked: true } },
      );
    await regen(req);
    req.session.userId = u.userId;
    req.session.csrf = secret();
    await sessions.insertOne({
      _id: digest(req.sessionID),
      userId: u.userId,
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
      { userId: u.userId },
      { $set: { lastLoginAt: u.lastLoginAt } },
    );
    await event(req, "AUTH_LOGIN_SUCCESS");
  }
  async function access(u, sid) {
    return new SignJWT({ sid })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer("finops")
      .setAudience("finops-api")
      .setSubject(u.userId)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(getPrivateKey());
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
      await users.updateOne({ userId: id }, { $set: { authVersion: randomUUID() } });
    await Promise.all([
      mfaChallenges.deleteMany({ userId: id }),
      mfaEnrollments.deleteOne({ _id: id }),
      sessions.updateMany({ userId: id }, { $set: { revoked: true } }),
      families.updateMany({ userId: id }, { $set: { revoked: true } }),
    ]);
  }
  async function loginJwt(req, res, u, mfaVerified = false) {
    if (u.mfaRequired && !u.mfa) fail(403,"MFA_ENROLLMENT_REQUIRED","Contact your administrator to recover required MFA enrollment");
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
      userId: u.userId,
      authVersion: authVersion(u),
      mfaVerified,
      expiresAt,
      revoked: false,
      createdAt: now(),
      lastActivity: now(),
      device: req.get("user-agent") || "",
    });
    const t = await issueRefresh(u.userId, sid, expiresAt);
    await logged(req, u, "jwt");
    res.cookie("finops.refresh", t, cookie()).json({
      accessToken: await access(u, sid),
      expiresIn: 900,
      tokenType: "Bearer",
      user: await safeUser(u),
    });
  }
  return { regen, save, revokeBrowserRefresh, loginSession, loginJwt, access, issueRefresh, revokeUser };
}
