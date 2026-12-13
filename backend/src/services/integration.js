import { requireRef } from "../domain/identifiers.js";
import { serializeIntegrationLog } from "../serializers/integration-log.js";
import { integrationModels } from "../models/integration.js";
import { randomUUID } from "node:crypto";
import { db, transactions } from "../db.js";
import { fail, fields, id } from "../domain.js";
import { risk } from "../risk.js";
export const logs = db.collection("integrationLogs");
const defaults = () => ({
  serviceName: "Simulated Financial Service",
  baseUrl: process.env.EXTERNAL_SERVICE_URL || "http://external-service:4000",
  timeout: 3000,
  authenticationType: process.env.EXTERNAL_API_KEY ? "Bearer" : "None",
  enabled: true,
});
export async function configuration() {
  return (
    (await integrationModels().Configuration.findById("external", { _id: 0 }).lean()) ||
    defaults()
  );
}
export function validateConfiguration(b) {
  fields(b, [
    "serviceName",
    "baseUrl",
    "timeout",
    "authenticationType",
    "enabled",
  ]);
  let u;
  try {
    u = new URL(b.baseUrl);
  } catch {
    fail(400, "VALIDATION", "Invalid service URL");
  }
  const allowed = (
    process.env.EXTERNAL_SERVICE_ALLOWED_ORIGINS || defaults().baseUrl
  )
    .split(",")
    .map((s) => s.trim());
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    !allowed.includes(u.origin)
  )
    fail(400, "VALIDATION", "Service origin is not allowlisted");
  if (
    typeof b.serviceName !== "string" ||
    !b.serviceName.trim() ||
    b.serviceName.length > 100 ||
    !Number.isInteger(b.timeout) ||
    b.timeout < 100 ||
    b.timeout > 30000 ||
    !["None", "Bearer"].includes(b.authenticationType) ||
    typeof b.enabled !== "boolean"
  )
    fail(400, "VALIDATION", "Invalid integration settings");
  if (b.authenticationType === "Bearer" && !process.env.EXTERNAL_API_KEY)
    fail(400, "VALIDATION", "Configure EXTERNAL_API_KEY in the environment");
  return {
    serviceName: b.serviceName.trim(),
    baseUrl: u.origin,
    timeout: b.timeout,
    authenticationType: b.authenticationType,
    enabled: b.enabled,
  };
}
export async function saveConfiguration(b, user) {
  const settings = validateConfiguration(b);
  await integrationModels().Configuration.updateOne(
    { _id: "external" },
    {
      $set: { ...settings, updatedBy: requireRef(user), updatedAt: new Date() },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true, runValidators: true },
  );
  return configuration();
}
export async function initializeIntegration() {
  await logs.createIndex({ transactionId: 1, createdAt: -1 });
  await integrationModels().Configuration.updateOne(
    { _id: "external" },
    {
      $setOnInsert: {
        ...defaults(),
        createdAt: new Date(),
        updatedAt: new Date(),
        updatedBy: null,
      },
    },
    { upsert: true, runValidators: true },
  );
}
// Explicit allowlist: never retain raw provider bodies, secrets, account identifiers or arbitrary error text.
const safeResponse = (data) => ({
  ...(["available", "Completed", "Pending", "Rejected"].includes(data?.status)
    ? { status: data.status }
    : {}),
  ...(typeof data?.verified === "boolean" ? { verified: data.verified } : {}),
  ...(typeof data?.externalReference === "string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.externalReference)
    ? { externalReference: data.externalReference }
    : {}),
});
export async function externalRequest(
  operation,
  endpoint,
  method = "GET",
  body,
  transaction,
  override,
) {
  const tx = transaction?.transactionId;
  const transactionId = transaction ? requireRef(transaction._id) : null;
  const accountId = operation === "VerifyAccount" ? body.accountId : null;
  const raw = override || (await configuration());
  const config = validateConfiguration(
    Object.fromEntries(Object.keys(defaults()).map((k) => [k, raw[k]])),
  );
  const start = Date.now();
  const log = {
    integrationId: randomUUID(),
    operation,
    transactionId: tx || null,
    externalReference: null,
    endpoint: operation === "VerifyStatus" ? "/api/transactions/:id" : endpoint,
    method,
    status: "Failed",
    httpStatus: null,
    responseTime: 0,
    requestData: body && !accountId
      ? { currency: body.currency, amountMinor: body.amountMinor }
      : {},
    responseData: {},
    errorMessage: null,
    createdAt: new Date(),
  };
  let result;
  try {
    if (!config.enabled) throw Error("Disabled");
    const headers = {
      "Content-Type": "application/json",
      ...(config.authenticationType === "Bearer"
        ? { Authorization: `Bearer ${process.env.EXTERNAL_API_KEY}` }
        : {}),
    };
    if (body?.transactionId) headers["Idempotency-Key"] = body.transactionId;
    const res = await fetch(config.baseUrl + endpoint, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(config.timeout),
      redirect: "error",
    });
    log.httpStatus = res.status;
    const data = await res.json();
    log.responseData = safeResponse(data);
    if (!res.ok) throw Error("HTTP " + res.status);
    if (operation === "SubmitTransaction" || operation === "VerifyStatus") {
      if (
        data.transactionId !== tx ||
        !["Completed", "Pending", "Rejected"].includes(data.status) ||
        typeof data.externalReference !== "string" ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(
          data.externalReference,
        )
      )
        throw Error("Invalid response");
      log.externalReference = data.externalReference;
    } else if (
      operation === "VerifyAccount" &&
      (data.verified !== true || data.accountId !== accountId)
    )
      throw Error("Account not verified");
    else if (operation === "TestConnection" && data.status !== "available")
      throw Error("Unavailable");
    log.status = "Success";
    result = data;
  } catch (e) {
    log.errorMessage =
      e.name === "TimeoutError"
        ? "Request timed out"
        : /^(HTTP \d+|Disabled|Invalid response|Account not verified|Unavailable)$/.test(
              e.message,
            )
          ? e.message
          : "External connection failed";
  } finally {
    log.responseTime = Date.now() - start;
    await integrationModels().Log.create({ ...log, transactionId });
  }
  return {
    ok: log.status === "Success",
    data: result,
    log: serializeIntegrationLog(log),
  };
}
export async function dispatchExternal(t) {
  if (
    t.status !== "Completed" ||
    !t.externalStatus ||
    t.externalStatus === "Completed" ||
    t.externalStatus === "Rejected"
  )
    return t;
  await risk.requireApproval(t);
  // The stable transaction UUID is the provider idempotency key. A retry after a timeout or crash cannot create a second external record.
  const lease = randomUUID(),
    now = new Date();
  const claimed = await transactions.findOneAndUpdate(
    {
      transactionId: t.transactionId,
      externalStatus: { $in: ["Pending", "Failed"] },
      $or: [
        { externalLeaseUntil: { $exists: false } },
        { externalLeaseUntil: { $lte: now } },
      ],
    },
    {
      $set: {
        externalLease: lease,
        externalLeaseUntil: new Date(now.getTime() + 120000),
      },
    },
    { returnDocument: "after" },
  );
  if (!claimed)
    return await transactions.findOne(
      { transactionId: t.transactionId },
      { projection: { _id: 0, externalLease: 0, externalLeaseUntil: 0 } },
    );
  try {
    const body = Object.fromEntries(
      [
        "transactionId",
        "sourceAccountId",
        "destinationAccountId",
        "amountMinor",
        "currency",
      ].map((k) => [k, t[k]]),
    );
    const a = await externalRequest(
      "VerifyAccount",
      "/api/accounts/verify",
      "POST",
      { accountId: t.sourceAccountId },
      claimed,
    );
    const b = a.ok
      ? await externalRequest(
          "VerifyAccount",
          "/api/accounts/verify",
          "POST",
          { accountId: t.destinationAccountId },
          claimed,
        )
      : a;
    if (b.ok)
      await transactions.updateOne(
        {
          transactionId: t.transactionId,
          externalLease: lease,
          externalSubmittedAt: { $exists: false },
        },
        { $set: { externalSubmittedAt: new Date().toISOString() } },
      );
    const r = b.ok
      ? await externalRequest(
          "SubmitTransaction",
          "/api/transactions",
          "POST",
          body,
          claimed,
        )
      : b;
    const patch = {
      externalStatus: r.ok ? r.data.status : "Failed",
      externalUpdatedAt: new Date().toISOString(),
      ...(r.ok ? { externalTransactionId: r.data.externalReference } : {}),
    };
    await transactions.updateOne(
      {
        transactionId: t.transactionId,
        externalLease: lease,
        externalStatus: { $nin: ["Completed", "Rejected"] },
      },
      { $set: patch },
    );
  } finally {
    await transactions.updateOne(
      { transactionId: t.transactionId, externalLease: lease },
      { $unset: { externalLease: "", externalLeaseUntil: "" } },
    );
  }
  return await transactions.findOne(
    { transactionId: t.transactionId },
    { projection: { _id: 0, externalLease: 0, externalLeaseUntil: 0 } },
  );
}
export async function verifyStatus(transactionId) {
  id(transactionId);
  const t = await transactions.findOne({ transactionId });
  if (!t || !t.externalStatus)
    fail(404, "NOT_FOUND", "External transaction not found");
  await risk.requireApproval(t);
  const r = await externalRequest(
    "VerifyStatus",
    "/api/transactions/" + transactionId,
    "GET",
    undefined,
    t,
  );
  if (r.ok)
    await transactions.updateOne(
      { transactionId },
      {
        $set: {
          externalStatus: r.data.status,
          externalTransactionId: r.data.externalReference,
          externalUpdatedAt: new Date().toISOString(),
        },
      },
    );
  return r.log;
}
export function dateFilter(q, field = "createdAt", native = false) {
  const range = {};
  for (const key of ["from", "to"])
    if (q[key]) {
      const v = q[key];
      if (
        typeof v !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v
      )
        fail(400, "VALIDATION", "Invalid date");
      const iso = v + (key === "from" ? "T00:00:00.000Z" : "T23:59:59.999Z");
      range[key === "from" ? "$gte" : "$lte"] = native ? new Date(iso) : iso;
    }
  if (q.from && q.to && q.from > q.to)
    fail(400, "VALIDATION", "Reversed dates");
  return Object.keys(range).length ? { [field]: range } : {};
}
export async function integrationStats(filter = {}) {
  const [s] = await logs
    .aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          successful: {
            $sum: { $cond: [{ $eq: ["$status", "Success"] }, 1, 0] },
          },
          averageResponseTime: { $avg: "$responseTime" },
        },
      },
    ])
    .toArray();
  const total = s?.total || 0,
    successful = s?.successful || 0;
  return {
    total,
    successful,
    failed: total - successful,
    successRate: total ? Math.round((10000 * successful) / total) / 100 : 0,
    averageResponseTime: Math.round(s?.averageResponseTime || 0),
  };
}
