import { randomUUID } from "node:crypto";
import { fail } from "../domain.js";
import { digest, secret, verifyPassword } from "./crypto.js";
import {
  newTotpSecret,
  matchingCounter,
  encryptSecret,
  decryptSecret,
  newRecoveryCodes,
  recoveryHash,
  provisioningUri,
  authVersion,
} from "./mfa.js";

// Authentication issuance and audit stay with the shared security layer.
export function mountMfaRoutes(
  r,
  {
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
  },
) {
  async function recentLogin(req) {
    if (
      !req.authCreatedAt ||
      Date.now() - new Date(req.authCreatedAt).getTime() > 600000
    )
      fail(
        403,
        "MFA_REAUTH",
        "Sign out and sign in again before changing two-factor settings",
      );
  }
  async function limitMfa(userId) {
    const window = Math.floor(Date.now() / 300000);
    const row = await mfaAttempts.findOneAndUpdate(
      { _id: `${userId}:${window}` },
      {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt: new Date((window + 1) * 300000) },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (row.count > 10)
      fail(
        429,
        "MFA_RATE_LIMIT",
        "Too many verification attempts. Try again in five minutes.",
      );
  }
  async function consumeFactor(u, code) {
    const base = { userId: u.userId, status: "Active", authVersion: authVersion(u) };
    const hash = recoveryHash(code);
    if (hash)
      return !!(
        await users.updateOne(
          { ...base, "mfa.recoveryHashes": hash },
          { $pull: { "mfa.recoveryHashes": hash } },
        )
      ).modifiedCount;
    const counter = matchingCounter(
      decryptSecret(u.mfa.encryptedSecret, u.userId),
      code,
      Date.now(),
      u.mfa.lastCounter,
    );
    if (counter === null) return false;
    return !!(
      await users.updateOne(
        { ...base, "mfa.lastCounter": { $lt: counter } },
        { $set: { "mfa.lastCounter": counter } },
      )
    ).modifiedCount;
  }
  async function beginMfa(req, res, u, provider, browser = false) {
    await revokeBrowserRefresh(req, res);
    if (req.session?.userId)
      await sessions.updateOne(
        { _id: digest(req.sessionID) },
        { $set: { revoked: true } },
      );
    await regen(req);
    const token = secret();
    await mfaChallenges.insertOne({
      _id: digest(token),
      userId: u.userId,
      provider,
      authVersion: authVersion(u),
      expiresAt: date(300000),
      attempts: 0,
    });
    if (browser) {
      req.session.mfaChallenge = token;
      await save(req);
    }
    req.user = u;
    req.authMethod = provider;
    await event(req, "AUTH_MFA_CHALLENGE");
    return {
      mfaRequired: true,
      ...(browser ? {} : { challengeToken: token }),
      expiresIn: 300,
    };
  }
  r.post("/mfa/login/verify", limiter, async (req, res) => {
    const token = req.body?.challengeToken ?? req.session?.mfaChallenge;
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token))
      fail(
        401,
        "MFA_CHALLENGE",
        "Invalid or expired verification challenge. Sign in again.",
      );
    const challenge = await mfaChallenges.findOneAndUpdate(
      { _id: digest(token), expiresAt: { $gt: now() }, attempts: { $lt: 5 } },
      { $inc: { attempts: 1 } },
      { returnDocument: "after" },
    );
    if (!challenge)
      fail(
        401,
        "MFA_CHALLENGE",
        "Invalid or expired verification challenge. Sign in again.",
      );
    const u = await active(challenge.userId);
    if (!u?.mfa || authVersion(u) !== challenge.authVersion)
      fail(
        401,
        "MFA_CHALLENGE",
        "Invalid or expired verification challenge. Sign in again.",
      );
    req.user = u;
    req.authMethod = challenge.provider;
    await limitMfa(u.userId);
    if (!(await consumeFactor(u, req.body?.code))) {
      await event(req, "AUTH_MFA_FAILURE", "Failure");
      fail(401, "MFA_INVALID", "Invalid or already used verification code");
    }
    const consumed = await mfaChallenges.findOneAndDelete({
      _id: challenge._id,
      expiresAt: { $gt: now() },
    });
    if (!consumed)
      fail(401, "MFA_CHALLENGE", "Verification challenge already used");
    delete req.session.mfaChallenge;
    await event(req, "AUTH_MFA_SUCCESS");
    if (challenge.provider === "jwt") return loginJwt(req, res, u, true);
    res.json(await loginSession(req, u, challenge.provider, res, true));
  });
  r.get("/mfa/status", auth, async (req, res) =>
    res.json({
      enabled: !!req.user.mfa,
      required: !!req.user.mfaRequired,
      recoveryCodesRemaining: req.user.mfa?.recoveryHashes.length ?? 0,
      setupAvailable: /^[a-fA-F0-9]{64}$/.test(
        process.env.MFA_ENCRYPTION_KEY || "",
      ),
    }),
  );
  r.post("/mfa/enroll", auth, limiter, async (req, res) => {
    await recentLogin(req);
    if (req.user.mfa)
      fail(409, "MFA_ENABLED", "Two-factor authentication is already enabled");
    if (
      req.user.passwordHash &&
      ["local", "jwt"].includes(req.authMethod) &&
      !(await verifyPassword(req.body?.password, req.user.passwordHash))
    )
      fail(403, "MFA_REAUTH", "Current password is incorrect");
    const key = newTotpSecret();
    await mfaEnrollments.replaceOne(
      { _id: req.user.userId },
      {
        _id: req.user.userId,
        authId: req.authId,
        authVersion: authVersion(req.user),
        encryptedSecret: encryptSecret(key, req.user.userId),
        expiresAt: date(600000),
      },
      { upsert: true },
    );
    await event(req, "AUTH_MFA_ENROLL_STARTED");
    res.json({
      secret: key,
      uri: provisioningUri(key, req.user.email),
      expiresIn: 600,
    });
  });
  r.post("/mfa/enable", auth, limiter, async (req, res) => {
    await recentLogin(req);
    if (req.user.mfa)
      fail(409, "MFA_ENABLED", "Two-factor authentication is already enabled");
    await limitMfa(req.user.userId);
    const filter = {
      _id: req.user.userId,
      authId: req.authId,
      authVersion: authVersion(req.user),
      expiresAt: { $gt: now() },
    };
    const pending = await mfaEnrollments.findOne(filter);
    if (!pending) fail(400, "MFA_ENROLLMENT", "Start a new enrollment");
    const counter = matchingCounter(
      decryptSecret(pending.encryptedSecret, req.user.userId),
      req.body?.code,
    );
    if (counter === null) {
      await event(req, "AUTH_MFA_FAILURE", "Failure");
      fail(400, "MFA_INVALID", "Invalid verification code");
    }
    if (
      !(await mfaEnrollments.findOneAndDelete({
        ...filter,
        encryptedSecret: pending.encryptedSecret,
      }))
    )
      fail(409, "MFA_ENROLLMENT", "Enrollment changed or expired");
    const codes = newRecoveryCodes();
    const changed = await users.updateOne(
      {
        userId: req.user.userId,
        status: "Active",
        authVersion: authVersion(req.user),
        mfa: { $exists: false },
      },
      {
        $set: {
          mfa: {
            encryptedSecret: pending.encryptedSecret,
            lastCounter: counter,
            recoveryHashes: codes.map(recoveryHash),
            enabledAt: now(),
          },
          authVersion: randomUUID(),
        },
      },
    );
    if (!changed.modifiedCount)
      fail(409, "MFA_STATE", "Security settings changed. Sign in again.");
    await revokeUser(req.user.userId, false);
    await event(req, "AUTH_MFA_ENABLED");
    res.json({ recoveryCodes: codes, signInRequired: true });
  });
  r.post("/mfa/disable", auth, limiter, async (req, res) => {
    await recentLogin(req);
    if (req.user.mfaRequired) fail(403,"MFA_POLICY_REQUIRED","Your administrator requires two-factor authentication");
    if (!req.user.mfa)
      fail(409, "MFA_DISABLED", "Two-factor authentication is not enabled");
    await limitMfa(req.user.userId);
    if (!(await consumeFactor(req.user, req.body?.code))) {
      await event(req, "AUTH_MFA_FAILURE", "Failure");
      fail(400, "MFA_INVALID", "Invalid or already used verification code");
    }
    const changed = await users.updateOne(
      {
        userId: req.user.userId,
        status: "Active",
        authVersion: authVersion(req.user),
        mfa: { $exists: true },
        mfaRequired: { $ne: true },
      },
      { $unset: { mfa: "" }, $set: { authVersion: randomUUID() } },
    );
    if (!changed.modifiedCount)
      fail(409, "MFA_STATE", "Security settings changed. Sign in again.");
    await revokeUser(req.user.userId, false);
    await event(req, "AUTH_MFA_DISABLED");
    res.json({ signInRequired: true });
  });
  return beginMfa;
}
