import { jwtVerify } from "jose";
import { fail } from "../domain/errors.js";
import { digest } from "./crypto.js";
import { validAuthVersion } from "./mfa.js";
import { reviewerRoles, stagePermission, allowedStage } from "./policy.js";

export function createAuthorization({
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
  getPublicKey,
}) {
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
          getPublicKey(),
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

  // Protect business routes by default; ownership is checked in database queries.
  async function protectBusiness(req, res, next) {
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
              actorId: req.user.userId,
              name: req.user.firstName + " " + req.user.lastName,
              role: req.user.roles[0],
            },
          ],
        });
      if (/^\/transactions\/[^/]+\/documents(?:\/[^/]+)?$/.test(path)) {
        if (own || !has(req,"transactions.read") || !has(req, read ? "documents.read" : "documents.create") || (!read && method !== "POST")) return deny(req);
        return next();
      }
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
      if (method === "POST" && (path === "/approvals/policies" || /^\/approvals\/policies\/[^/]+\/activate$/.test(path))) permission = "approvals.policies.manage";
      else if (read && ["/risk/analytics","/risk/alerts"].includes(path)) permission = "risk.assessments.read";
      else if (method === "POST" && /^\/risk\/alerts\/[^/]+\/acknowledge$/.test(path)) permission = "risk.alerts.acknowledge";
      else if (path === "/risk/preview" && method === "POST") permission = "risk.assessments.read";
      else if (path.startsWith("/dashboard")) permission = "dashboard.read";
      else if (path.startsWith("/clients") && !read)
        permission = method === "POST" ? "clients.create" : "clients.update";
      else if (path.startsWith("/accounts") && !read)
        permission = method === "PATCH" ? "accounts.update" : "accounts.create";
      else if (path.endsWith("/process") && method === "POST")
        permission = "transactions.process";
      else if (path.startsWith("/risk-policies") && !read) {
        permission = path.endsWith("/activate")
          ? "risk.policies.activate"
          : method === "POST"
            ? "risk.policies.create"
            : "risk.policies.update";
        req.body = { ...req.body, actorId: req.user.userId };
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
                actorId: req.user.userId,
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
        req.body = { ...req.body, actorId: req.user.userId };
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


  async function securityErrorAudit(e, req, res, next) {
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
  return { auth, deny, has, need, protectBusiness, securityErrorAudit };
}
