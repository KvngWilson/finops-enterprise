import { logRows } from "../repositories/integration-repository.js";
import { serializeIntegrationLog } from "../serializers/integration-log.js";
import { db, accounts, transactions, clients } from "../db.js";
import { fail, metadata, id } from "../domain.js";
import { dateFilter } from "./integration.js";
export const reportTypes = [
  "financial",
  "transactions",
  "clients",
  "risk",
  "approvals",
  "integrations",
];
export const filtersByType = {
  financial: [
    "from",
    "to",
    "currency",
    "accountType",
    "clientId",
    "transactionType",
    "status",
  ],
  transactions: [
    "from",
    "to",
    "currency",
    "accountType",
    "clientId",
    "transactionType",
    "status",
  ],
  clients: ["from", "to", "accountType", "clientId", "status"],
  risk: [
    "from",
    "to",
    "riskLevel",
    "clientId",
    "currency",
    "accountType",
    "transactionType",
    "status",
  ],
  approvals: [
    "from",
    "to",
    "riskLevel",
    "clientId",
    "currency",
    "accountType",
    "transactionType",
    "status",
  ],
  integrations: ["from", "to", "status", "operation"],
};
const projection = (keys) =>
  Object.fromEntries([["_id", 0], ...keys.map((k) => [k, 1])]);
const txKeys = [
  "transactionId",
  "referenceNumber",
  "transactionType",
  "amountMinor",
  "currency",
  "status",
  "createdAt",
  "processedAt",
  "sourceAccountId",
  "destinationAccountId",
  "riskLevel",
  "approvalStatus",
  "externalStatus",
];
const accKeys = [
  "accountId",
  "clientId",
  "accountType",
  "currency",
  "balanceMinor",
  "status",
  "createdAt",
];
const clientKeys = [
  "clientId",
  "companyName",
  "industry",
  "status",
  "createdAt",
];
const integrationKeys = [
  "integrationId",
  "operation",
  "transactionId",
  "externalReference",
  "status",
  "responseTime",
  "httpStatus",
  "createdAt",
];
const riskKeys = [
  "assessmentId",
  "transactionId",
  "riskLevel",
  "riskScore",
  "approvalRequired",
  "assessedAt",
  "triggeredRules",
];
const approvalKeys = [
  "workflowId",
  "transactionId",
  "status",
  "currentStage",
  "createdAt",
  "updatedAt",
];
const read = (c, f, keys) =>
  c
    .aggregate([
      { $match: f },
      { $project: projection(keys) },
      { $sort: { createdAt: -1 } },
    ])
    .toArray();
const group = (rows, key) => {
  const out = {};
  for (const r of rows) {
    const v = String(r[key] ?? "Unknown");
    out[v] = (out[v] || 0) + 1;
  }
  return out;
};
const trend = (rows, key = "createdAt") => {
  const out = {};
  for (const r of rows) {
    if (!r[key]) continue;
    const m = new Date(r[key]).toISOString().slice(0, 7);
    out[m] = (out[m] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(out).sort());
};
const avg = (rows) =>
  rows.length ? Math.round(rows.reduce((a, b) => a + b, 0) / rows.length) : 0;
const statusOptions = {
  financial: metadata.transactionStatuses,
  transactions: metadata.transactionStatuses,
  clients: metadata.clientStatuses,
  risk: metadata.transactionStatuses,
  approvals: [
    "Pending",
    "InReview",
    "Escalated",
    "Approved",
    "Rejected",
    "Cancelled",
  ],
  integrations: ["Success", "Failed"],
};
export function validateFilters(type, q) {
  if (!reportTypes.includes(type)) fail(404, "NOT_FOUND", "Report not found");
  for (const [k, v] of Object.entries(q)) {
    if (
      typeof v !== "string" ||
      (!filtersByType[type].includes(k) && k !== "format")
    )
      fail(400, "VALIDATION", "Invalid report filter: " + k);
    if (!v) continue;
    const values = {
      currency: metadata.currencies,
      accountType: metadata.accountTypes,
      transactionType: metadata.transactionTypes,
      riskLevel: ["Low", "Medium", "High", "Critical"],
      status: statusOptions[type],
      operation: [
        "TestConnection",
        "VerifyAccount",
        "SubmitTransaction",
        "VerifyStatus",
      ],
    }[k];
    if (values && !values.includes(v)) fail(400, "VALIDATION", "Invalid " + k);
    if (k === "clientId") id(v);
  }
  dateFilter(q);
}
import { cashFlowSeries } from "./cash-flow-series.js";
import { financialSummary } from "./financial-summary.js";
export async function report(type, q, req) {
  validateFilters(type, q);
  const own = req.customerId;
  if (own && q.clientId && q.clientId !== own)
    fail(403, "FORBIDDEN", "Access denied");
  const clientId = own || q.clientId;
  const scoped = !!(clientId || q.accountType || q.currency);
  const af = {
    ...(clientId ? { clientId } : {}),
    ...(q.accountType ? { accountType: q.accountType } : {}),
    ...(q.currency ? { currency: q.currency } : {}),
  };
  if (type === "integrations") {
    const f = {
      ...dateFilter(q, "createdAt", true),
      ...(q.status ? { status: q.status } : {}),
      ...(q.operation ? { operation: q.operation } : {}),
    };
    const rows = (await logRows(f, [{$project:projection(integrationKeys)},{$sort:{createdAt:-1}}]).toArray()).map(serializeIntegrationLog);
    const successful = rows.filter((r) => r.status === "Success").length;
    return {
      type,
      summary: {
        total: rows.length,
        successful,
        failed: rows.length - successful,
        successRate: rows.length
          ? Math.round((successful / rows.length) * 10000) / 100
          : 0,
        averageResponseTime: avg(rows.map((r) => r.responseTime || 0)),
      },
      distribution: group(rows, "status"),
      trend: trend(rows),
      rows,
    };
  }
  const ac = await read(accounts, af, accKeys),
    ids = new Set(ac.map((a) => a.accountId));
  const tf = {
    ...(type === "risk" || type === "approvals" || type === "clients"
      ? {}
      : dateFilter(q)),
    ...(q.currency ? { currency: q.currency } : {}),
    ...(q.transactionType ? { transactionType: q.transactionType } : {}),
    ...(q.riskLevel ? { riskLevel: q.riskLevel } : {}),
    ...(q.status && ["financial", "transactions", "risk"].includes(type)
      ? { status: q.status }
      : {}),
    ...(scoped
      ? {
          $or: [
            { sourceAccountId: { $in: [...ids] } },
            { destinationAccountId: { $in: [...ids] } },
          ],
        }
      : {}),
  };
  const tx = await read(transactions, tf, txKeys);
  if (type === "financial" || type === "transactions") {
    const summary = financialSummary(tx, ac, scoped ? ids : null);
    const rows = tx.map((t) =>
      own
        ? {
            ...t,
            sourceAccountId: ids.has(t.sourceAccountId)
              ? t.sourceAccountId
              : null,
            destinationAccountId: ids.has(t.destinationAccountId)
              ? t.destinationAccountId
              : null,
          }
        : t,
    );
    return {
      type,
      summary: {
        total: tx.length,
        byCurrency: summary,
        ...(type === "transactions"
          ? { byType: group(tx, "transactionType") }
          : {}),
      },
      distribution: group(tx, "status"),
      trend: trend(tx),
      ...(type === "financial" ? { cashFlow: cashFlowSeries(tx, scoped ? ids : null) } : {}),
      rows,
    };
  }
  if (type === "clients") {
    const cf = {
      ...dateFilter(q),
      ...(clientId ? { clientId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.accountType
        ? {
            clientId: {
              $in: [...new Set(ac.map((a) => a.clientId))].filter(
                (x) => !clientId || x === clientId,
              ),
            },
          }
        : {}),
    };
    const cs = await read(clients, cf, clientKeys);
    const rows = cs.map((c) => {
      const a = ac.filter((a) => a.clientId === c.clientId),
        aids = new Set(a.map((a) => a.accountId));
      return {
        ...c,
        accounts: a.length,
        transactions: tx.filter(
          (t) =>
            aids.has(t.sourceAccountId) || aids.has(t.destinationAccountId),
        ).length,
      };
    });
    return {
      type,
      summary: {
        total: rows.length,
        active: rows.filter((r) => r.status === "Active").length,
        inactive: rows.filter((r) => r.status === "Inactive").length,
        accounts: rows.reduce((a, b) => a + b.accounts, 0),
      },
      distribution: group(
        ac.filter((a) => cs.some((c) => c.clientId === a.clientId)),
        "accountType",
      ),
      trend: trend(rows),
      rows,
    };
  }
  const txIds = tx.map((t) => t.transactionId);
  const restrict = { transactionId: { $in: txIds } };
  if (type === "risk") {
    const raw = await read(
      db.collection("risk_assessments"),
      {
        ...restrict,
        ...dateFilter(q, "assessedAt"),
        ...(q.riskLevel ? { riskLevel: q.riskLevel } : {}),
      },
      riskKeys,
    );
    const cases = await read(
      db.collection("risk_cases"),
      { assessmentId: { $in: raw.map((a) => a.assessmentId) } },
      ["assessmentId", "status"],
    );
    const rows = raw.map((r) => {
      const { triggeredRules, ...safe } = r;
      return {
        ...safe,
        alerts: Array.isArray(triggeredRules) ? triggeredRules.length : 0,
        cases: cases.filter((c) => c.assessmentId === r.assessmentId).length,
      };
    });
    return {
      type,
      summary: {
        total: rows.length,
        high: rows.filter((r) => r.riskLevel === "High").length,
        critical: rows.filter((r) => r.riskLevel === "Critical").length,
        alerts: rows.reduce((a, b) => a + b.alerts, 0),
        openCases: cases.filter((c) => c.status !== "Resolved").length,
      },
      distribution: group(rows, "riskLevel"),
      trend: trend(rows, "assessedAt"),
      rows,
    };
  }
  const raw = await read(
    db.collection("approval_workflows"),
    {
      ...restrict,
      ...dateFilter(q),
      ...(q.status ? { status: q.status } : {}),
    },
    approvalKeys,
  );
  const pending = raw.filter((r) =>
    ["Pending", "InReview", "Escalated"].includes(r.status),
  );
  const rows = raw.map((r) => ({
    ...r,
    riskLevel: tx.find((t) => t.transactionId === r.transactionId)?.riskLevel,
    processingTimeMs: ["Approved", "Rejected"].includes(r.status)
      ? Date.parse(r.updatedAt) - Date.parse(r.createdAt)
      : null,
  }));
  return {
    type,
    summary: {
      total: rows.length,
      pending: pending.length,
      approved: rows.filter((r) => r.status === "Approved").length,
      rejected: rows.filter((r) => r.status === "Rejected").length,
      averageProcessingTimeMs: avg(
        rows.map((r) => r.processingTimeMs).filter(Number.isFinite),
      ),
      workload: group(pending, "currentStage"),
    },
    distribution: group(rows, "status"),
    trend: trend(rows),
    rows,
  };
}
