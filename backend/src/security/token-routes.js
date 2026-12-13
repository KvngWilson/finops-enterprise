import { fail } from "../domain/errors.js";
import { digest } from "./crypto.js";
import { validAuthVersion } from "./mfa.js";

export function mountTokenRoutes(r, {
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
}) {
  r.post("/jwt/refresh", refreshLimiter, async (req, res) => {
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
          { userId: row.userId, status: "Active" },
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
          token: await issueRefresh(u.userId, row.family, row.expiresAt, {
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
        req.user = await users.findOne({ userId: row.userId });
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
}
