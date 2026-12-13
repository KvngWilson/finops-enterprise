import { clientProfile, profileFields, accountSettings } from "./domain/profile-fields.js";
import { requestContext } from "./middleware/request-context.js";
import { mountIntegrations } from "./routes/integrations.js";
import { mountTransactionDocuments } from "./routes/transaction-documents.js";
import { mountReports } from "./routes/reports.js";
import {
  mountSecurity,
  protectBusiness,
  securityErrorAudit,
} from "./security/index.js";
import { createApprovalPolicyService } from "./services/approval-policy-service.js";
import { createRiskAlerts } from "./services/risk-alerts.js";
import { risk } from "./risk.js";
import express from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";
import { clients, accounts, transactions, db } from "./db.js";
import {
  metadata,
  fields,
  str,
  choice,
  id,
  money,
  fail,
  clean,
} from "./domain.js";
import { initiate, processTransfer } from "./transfers.js";
const now = () => new Date().toISOString();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const find = async (c, key, value) => {
  const r = await c.findOne({ [key]: id(value) }, { projection: clean });
  if (!r) fail(404, "NOT_FOUND", "Resource not found");
  return r;
};
function publicTx(t) {
  const { _id, requestHash, idempotencyKey, externalLease, externalLeaseUntil, ...rest } = t;
  return rest;
}
async function list(c, q, filter, sort, transform = (x) => x) {
  const page = Number(q.page ?? 1),
    pageSize = Number(q.pageSize ?? 10);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100 ||
    !Number.isSafeInteger((page - 1) * pageSize)
  )
    fail(400, "VALIDATION", "Invalid pagination");
  const total = await c.countDocuments(filter);
  const data = (
    await c
      .find(filter, { projection: clean })
      .sort(sort)
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .toArray()
  ).map(transform);
  return {
    data,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}
function filterEnums(q, defs) {
  const f = {};
  for (const [k, opts] of Object.entries(defs))
    if (q[k] !== undefined) f[k] = choice(q[k], k, opts);
  return f;
}
const clientFields = [
  "companyName",
  "registrationNumber",
  "industry",
  "country",
  "contactEmail",
  "contactPhone",
];
function validateClient(b, partial = false) {
  const out = {};
  for (const k of clientFields) {
    if (partial && b[k] === undefined) continue;
    out[k] = str(b[k], k);
    if (k === "registrationNumber") out[k] = out[k].toUpperCase();
    if (k === "industry") choice(out[k], k, metadata.industries);
    if (k === "country") choice(out[k], k, metadata.countries);
    if (k === "contactEmail" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out[k]))
      fail(400, "VALIDATION", "Invalid email");
  }
  return out;
}
export function createApp() {
  const app = express();
  app.get("/live", (_req, res) => res.sendStatus(200));
  if (process.env.INTERNAL_METRICS === "1") {
    let requests = 0, errors = 0;
    app.get("/metrics", (_req, res) => {
      res.type("text/plain").send(
        `finops_requests_total ${requests}\nfinops_errors_total ${errors}\n`,
      );
    });
    app.use((_req, res, next) => {
      res.once("finish", () => {
        requests++;
        if (res.statusCode >= 500) errors++;
      });
      next();
    });
  }
  app.use(requestContext());
  app.use(
    cors({ origin: process.env.FRONTEND_ORIGIN || "http://localhost:8080", exposedHeaders: ["X-Request-ID"] }),
  );
  app.use(express.json({ limit: "64kb" }));
  mountSecurity(app);
  const r = express.Router();
  app.use("/api/v1", r);
  app.use("/api", (req,res,next) => /^\/(integrations|reports)(?:\/|$)/.test(req.path) ? r(req,res,next) : next());
  r.use(protectBusiness);
  r.use((req, res, next) => {
    if (Object.values(req.query).some((v) => typeof v !== "string"))
      fail(400, "VALIDATION", "Query parameters must be scalar strings");
    next();
  });
  mountIntegrations(r);
  mountReports(r);
  mountTransactionDocuments(r);
  const send = (res, data, status = 200) => res.status(status).json({ data });
  r.get("/health", async (req, res) => {
    await db.command({ ping: 1 });
    res.json({ status: "ok", timestamp: now() });
  });
  r.get("/metadata", (req, res) => send(res, metadata));
  r.get("/clients", async (req, res) => {
    const q = req.query,
      f = filterEnums(q, {
        status: metadata.clientStatuses,
        industry: metadata.industries,
        country: metadata.countries,
      });
    if (q.search) {
      const re = { $regex: esc(str(q.search, "search")), $options: "i" };
      f.$or = [{ companyName: re }, { registrationNumber: re }];
    }
    res.json(await list(clients, q, f, { companyName: 1, clientId: 1 }));
  });
  r.post("/clients", async (req, res) => {
    fields(req.body, [...clientFields, ...profileFields]);
    const d = {
      ...validateClient(req.body),
      ...clientProfile(req.body),
      clientId: randomUUID(),
      status: "Active",
      createdAt: now(),
      updatedAt: now(),
    };
    await clients.insertOne({ ...d });
    res.location(`/api/v1/clients/${d.clientId}`);
    send(res, d, 201);
  });
  r.get("/clients/:id", async (req, res) => {
    const d = await find(clients, "clientId", req.params.id);
    send(res, {
      ...d,
      accounts: await accounts
        .find({ clientId: d.clientId }, { projection: clean })
        .toArray(),
    });
  });
  r.patch("/clients/:id", async (req, res) => {
    fields(req.body, [
      ...clientFields.filter((k) => k !== "registrationNumber"),
      ...profileFields,
      "status",
    ]);
    const d = { ...validateClient(req.body, true), ...clientProfile(req.body) };
    if (req.body.status !== undefined)
      d.status = choice(req.body.status, "status", metadata.clientStatuses);
    const result = await clients.findOneAndUpdate(
      { clientId: id(req.params.id) },
      { $set: { ...d, updatedAt: now() } },
      { returnDocument: "after", projection: clean },
    );
    if (!result) fail(404, "NOT_FOUND", "Client not found");
    send(res, result);
  });
  r.get("/accounts", async (req, res) => {
    const q = req.query,
      f = filterEnums(q, {
        accountType: metadata.accountTypes,
        currency: metadata.currencies,
        status: metadata.accountStatuses,
      });
    if (q.clientId) f.clientId = id(q.clientId);
    if (req.customerId) f.clientId = req.customerId;
    if(q.search){const re={$regex:esc(str(q.search,"search")),$options:"i"}; f.$or=[{accountNumber:re}]; if(!req.customerId){const matches=await clients.find({companyName:re},{projection:{clientId:1}}).toArray(); f.$or.push({clientId:{$in:matches.map(c=>c.clientId)}});}}
    const result=await list(accounts,q,f,{createdAt:-1,accountId:-1});
    if(!req.customerId){const owners=await clients.find({clientId:{$in:result.data.map(a=>a.clientId)}},{projection:{clientId:1,companyName:1}}).toArray(); const names=new Map(owners.map(c=>[c.clientId,c.companyName])); result.data=result.data.map(a=>({...a,clientName:names.get(a.clientId)}));}
    res.json(result);
  });
  r.post("/accounts", async (req, res) => {
    const b = req.body;
    fields(b, ["clientId", "accountType", "currency", "balanceMinor"]);
    const owner = await find(clients, "clientId", b.clientId);
    if (owner.status !== "Active")
      fail(409, "INACTIVE_OWNER", "Client is not active");
    const d = {
      clientId: owner.clientId,
      accountId: randomUUID(),
      accountNumber: `SIM-${randomUUID()}`,
      accountType: choice(b.accountType, "accountType", metadata.accountTypes),
      currency: choice(b.currency, "currency", metadata.currencies),
      balanceMinor: money(b.balanceMinor),
      status: "Active",
      createdAt: now(),
    };
    await accounts.insertOne({ ...d });
    res.location(`/api/v1/accounts/${d.accountId}`);
    send(res, d, 201);
  });
  r.patch("/accounts/:id", async (req, res) => {
    const settings = accountSettings(req.body);
    const updated = await accounts.findOneAndUpdate({accountId: id(req.params.id)}, {$set: {...settings, updatedAt: now()}}, {returnDocument: "after", projection: clean});
    if (!updated) fail(404, "NOT_FOUND", "Account not found");
    send(res, updated);
  });
  r.get("/accounts/:id", async (req, res) => {
    const d = await find(accounts, "accountId", req.params.id);
    send(res, {
      ...d,
      client: req.customerId
        ? null
        : await find(clients, "clientId", d.clientId),
    });
  });
  r.get("/transactions", async (req, res) => {
    const q = req.query,
      f = filterEnums(q, { status: metadata.transactionStatuses, currency:metadata.currencies });
    if(q.riskLevel) f.riskLevel=choice(q.riskLevel,"riskLevel",["Low","Medium","High","Critical"]);
    if(q.approvalStatus) f.approvalStatus=choice(q.approvalStatus,"approvalStatus",["Pending","InReview","Approved","Rejected","Escalated","NotRequired","LegacyProtected"]);
    if (q.sourceAccountId) f.sourceAccountId = id(q.sourceAccountId);
    if (q.accountId) {
      const a = id(q.accountId);
      f.$or = [{ sourceAccountId: a }, { destinationAccountId: a }];
    }
    if (q.search)
      f.referenceNumber = {
        $regex: esc(str(q.search, "search")),
        $options: "i",
      };
    for (const k of ["from", "to"])
      if (q[k] !== undefined) {
        const v = q[k];
        if (
          typeof v !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
          !Number.isFinite(Date.parse(v)) ||
          new Date(v).toISOString().slice(0, 10) !== v
        )
          fail(400, "VALIDATION", "Invalid date");
        f.createdAt ??= {};
        f.createdAt[k === "from" ? "$gte" : "$lte"] =
          v + (k === "from" ? "T00:00:00.000Z" : "T23:59:59.999Z");
      }
    if (q.from && q.to && q.from > q.to)
      fail(400, "VALIDATION", "Reversed date range");
    if (req.customerId)
      f.$and = [
        {
          $or: [
            { sourceAccountId: { $in: req.ownedAccountIds } },
            { destinationAccountId: { $in: req.ownedAccountIds } },
          ],
        },
      ];
    const result=await list(transactions,q,f,{createdAt:-1,transactionId:-1},publicTx);
    // Staff with account-read permission may see account numbers in the directory.
    // Customer queries never enrich the other party's account details.
    if(!req.customerId && req.permissions?.includes("accounts.read")){
      const ids=[...new Set(result.data.flatMap(t=>[t.sourceAccountId,t.destinationAccountId]))];
      const linked=await accounts.find({accountId:{$in:ids}},{projection:{accountId:1,accountNumber:1}}).toArray();
      const numbers=new Map(linked.map(a=>[a.accountId,a.accountNumber]));
      result.data=result.data.map(t=>({...t,sourceAccountNumber:numbers.get(t.sourceAccountId),destinationAccountNumber:numbers.get(t.destinationAccountId)}));
    }
    res.json(result);
  });
  r.post("/transactions", async (req, res) => {
    const { record, replayed } = await initiate(
      req.body,
      req.get("Idempotency-Key"),
      req.user.userId,
    );
    res.location(`/api/v1/transactions/${record.transactionId}`);
    send(res, publicTx(record), replayed ? 200 : 201);
  });
  r.get("/transactions/:id", async (req, res) => {
    const d = await find(transactions, "transactionId", req.params.id);
    send(res, {
      ...publicTx(d),
      sourceAccount:
        !req.customerId || req.ownedAccountIds.includes(d.sourceAccountId)
          ? await find(accounts, "accountId", d.sourceAccountId)
          : null,
      destinationAccount:
        !req.customerId || req.ownedAccountIds.includes(d.destinationAccountId)
          ? await find(accounts, "accountId", d.destinationAccountId)
          : null,
    });
  });
  r.post("/transactions/:id/process", async (req, res) =>
    send(res, publicTx(await processTransfer(req.params.id))),
  );
  r.get("/dashboard/summary", async (req, res) => {
    const [
      totalClients,
      activeClients,
      totalAccounts,
      activeAccounts,
      totalTransactions,
      counts,
      recentTransactions,
    ] = await Promise.all([
      clients.countDocuments(),
      clients.countDocuments({ status: "Active" }),
      accounts.countDocuments(),
      accounts.countDocuments({ status: "Active" }),
      transactions.countDocuments(),
      transactions
        .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
        .toArray(),
      transactions
        .find({}, { projection: clean })
        .sort({ createdAt: -1, transactionId: -1 })
        .limit(5)
        .toArray(),
    ]);
    const volumes = await transactions.aggregate([{ $match: {status:"Completed"} }, {$group:{_id:"$currency", total:{$sum:"$amountMinor"}}}]).toArray();
    const statusCounts = { Pending: 0, Completed: 0, Rejected: 0 };
    for (const c of counts) statusCounts[c._id] = c.count;
    send(res, {
      totalClients,
      activeClients,
      totalAccounts,
      activeAccounts,
      totalTransactions,
      pendingTransactions: statusCounts.Pending,
      completedTransactions: statusCounts.Completed,
      rejectedTransactions: statusCounts.Rejected,
      statusCounts,
      completedVolumeByCurrency:Object.fromEntries(volumes.map(v=>[v._id,v.total])),
      recentTransactions: recentTransactions.map(publicTx),
    });
  });
  r.get("/risk-policies", async (req, res) =>
    res.json(await risk.listPolicies(req.query)),
  );
  r.post("/risk-policies", async (req, res) =>
    send(res, await risk.createPolicy(req.body, req.body.actorId), 201),
  );
  r.get("/risk-policies/:id", async (req, res) =>
    send(res, await risk.getPolicy(req.params.id)),
  );
  r.put("/risk-policies/:id", async (req, res) =>
    send(
      res,
      await risk.updatePolicy(req.params.id, req.body, req.body.actorId),
    ),
  );
  r.post("/risk-policies/:id/activate", async (req, res) =>
    send(res, await risk.activatePolicy(req.params.id, req.body.actorId)),
  );
  const riskAlerts = createRiskAlerts(db);
  r.get("/risk/analytics", async (req,res)=>send(res,await riskAlerts.analytics()));
  r.get("/risk/alerts", async (req,res)=>send(res,await riskAlerts.recent()));
  r.post("/risk/alerts/:id/acknowledge", async (req,res)=>{fields(req.body,[]);send(res,await riskAlerts.acknowledge(req.params.id,req.user.userId));});
  r.post("/risk/preview", async (req,res) => send(res,await risk.previewTransfer(req.body)));
  r.get("/risk-assessments", async (req, res) =>
    res.json(await risk.listAssessments(req.query)),
  );
  r.get("/risk-assessments/:id", async (req, res) =>
    send(res, await risk.getAssessment(req.params.id)),
  );
  r.get("/risk/dashboard", async (req, res) =>
    send(res, await risk.dashboard()),
  );
  const approvalPolicyService = createApprovalPolicyService(db);
  r.post("/approvals/policies", async(req,res)=>send(res,await approvalPolicyService.create(req.body,req.user.userId),201));
  r.post("/approvals/policies/:id/activate", async(req,res)=>{fields(req.body,[]);send(res,await approvalPolicyService.activate(id(req.params.id),req.user.userId));});
  r.get("/approvals/policies", async (req,res)=>send(res,await risk.listApprovalPolicies()));
  r.get("/approval-workflows", async (req, res) =>
    res.json(await risk.listWorkflows(req.query)),
  );
  r.get("/approval-workflows/:id", async (req, res) =>
    send(res, await risk.getWorkflow(req.params.id)),
  );
  r.get("/approval-workflows/:id/decisions", async (req, res) =>
    send(res, await risk.decisionsFor(req.params.id)),
  );
  r.post("/approval-workflows/:id/decisions", async (req, res) =>
    send(
      res,
      await risk.submitDecision(req.params.id, {
        ...req.body,
        idempotencyKey: req.get("Idempotency-Key") ?? req.body.idempotencyKey,
      }),
    ),
  );
  r.post("/approval-workflows/:id/escalate", async (req, res) =>
    send(
      res,
      await risk.escalate(req.params.id, {
        ...req.body,
        idempotencyKey: req.get("Idempotency-Key") ?? req.body.idempotencyKey,
      }),
    ),
  );
  r.get("/approvals/dashboard", async (req, res) =>
    send(res, await risk.approvalDashboard()),
  );
  r.get("/approvals/queue", async (req, res) =>
    res.json(await risk.listWorkflows({ ...req.query, queue: "true" })),
  );
  r.get("/workflow-actors", async (req, res) =>
    send(res, await risk.listActors()),
  );
  app.use((req, res) =>
    res
      .status(404)
      .json({ error: { code: "NOT_FOUND", message: "Endpoint not found" } }),
  );
  app.use(securityErrorAudit);
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e);
    const status = e.code === 11000 ? 409 : e.status || 500;

    res
      .status(status)
      .json({
        error: {
          code:
            e.code === 11000
              ? "DUPLICATE"
              : typeof e.code === "string"
                ? e.code
                : status === 400
                  ? "VALIDATION"
                  : "SERVER_ERROR",
          message:
            status >= 500
              ? "Internal server error"
              : e.code === 11000
                ? "Duplicate record"
                : e.message,
        },
      });
  });
  return app;
}
