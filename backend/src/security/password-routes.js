import nodemailer from "nodemailer";
import { randomUUID } from "node:crypto";
import { fail } from "../domain/errors.js";
import { digest, secret, hashPassword, verifyPassword } from "./crypto.js";

export function mountPasswordRoutes(r, {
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
}) {
  r.post("/password/change", auth, limiter, async (req, res) => {
    if (
      !(await verifyPassword(req.body.currentPassword, req.user.passwordHash))
    ) {
      await event(req, "AUTH_PASSWORD_CHANGE", "Failure");
      return deny(req);
    }
    await users.updateOne(
      { userId: req.user.userId },
      {
        $set: {
          passwordHash: await hashPassword(req.body.password),
          authVersion: randomUUID(),
          updatedAt: now(),
        },
      },
    );
    await revokeUser(req.user.userId, false);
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
        userId: u.userId,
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
          { userId: row.userId, status: kind === "invite" ? "Pending" : "Active" },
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
}
