import { publicLog } from "../repositories/integration-refs.js";
import {
  configuration,
  saveConfiguration,
  validateConfiguration,
  externalRequest,
  logs,
  integrationStats,
  dateFilter,
  verifyStatus,
} from "../services/integration.js";
import { event } from "../security/index.js";
import { fail, id } from "../domain.js";
const operations = [
  "TestConnection",
  "VerifyAccount",
  "SubmitTransaction",
  "VerifyStatus",
];
export function mountIntegrations(r) {
  const send = (res, data) => res.json({ data });
  r.get("/integrations/overview", async (req, res) => {
    const c = await configuration(),
      stats = await integrationStats();
    const recent = await logs
      .find({}, { projection: { _id: 0, requestData: 0, responseData: 0 } })
      .sort({ createdAt: -1 })
      .limit(10)
      .toArray();
    const last = await logs.findOne(
      { operation: "TestConnection" },
      { sort: { createdAt: -1 } },
    );
    const activity = await logs
      .aggregate([
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    send(res, {
      ...stats,
      lastCheckedAt: last?.createdAt || null,
      trend: Object.fromEntries(activity.map((x) => [x._id, x.count])),
      availability: !c.enabled
        ? "Disabled"
        : last
          ? last.status === "Success"
            ? "Available (last check)"
            : "Unavailable (last check)"
          : "Not tested",
      recent: recent.map(publicLog),
    });
  });
  r.get("/integrations/configuration", async (req, res) =>
    send(res, await configuration()),
  );
  r.put("/integrations/configuration", async (req, res) => {
    const c = await saveConfiguration(req.body, req.user._id);
    await event(req, "INTEGRATION_CONFIGURATION_UPDATED", "Success", {
      serviceName: c.serviceName,
      baseUrl: c.baseUrl,
      timeout: c.timeout,
      enabled: c.enabled,
      authenticationType: c.authenticationType,
    });
    send(res, c);
  });
  r.post("/integrations/test", async (req, res) => {
    const c = Object.keys(req.body || {}).length
      ? validateConfiguration(req.body)
      : undefined;
    send(
      res,
      (
        await externalRequest(
          "TestConnection",
          "/api/health",
          "GET",
          undefined,
          undefined,
          c,
        )
      ).log,
    );
  });
  r.post("/integrations/verify-account/:id", async (req, res) =>
    send(
      res,
      (
        await externalRequest("VerifyAccount", "/api/accounts/verify", "POST", {
          accountId: id(req.params.id),
        })
      ).log,
    ),
  );
  r.post("/integrations/verify-status/:id", async (req, res) =>
    send(res, await verifyStatus(req.params.id)),
  );
  r.get("/integrations/history", async (req, res) => {
    const q = req.query,
      f = dateFilter(q, "createdAt", true);
    if (q.operation) {
      if (!operations.includes(q.operation))
        fail(400, "VALIDATION", "Invalid operation");
      f.operation = q.operation;
    }
    if (q.status) {
      if (!["Success", "Failed"].includes(q.status))
        fail(400, "VALIDATION", "Invalid status");
      f.status = q.status;
    }
    if (q.search) {
      if (q.search.length > 100) fail(400, "VALIDATION", "Search too long");
      const re = {
        $regex: q.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        $options: "i",
      };
      f.$or = [
        "integrationId",
        "transactionId",
        "transactionUuid",
        "externalReference",
        "operation",
      ].map((k) => ({ [k]: re }));
    }
    const page = Number(q.page || 1),
      pageSize = Number(q.pageSize || 10);
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      !Number.isSafeInteger((page - 1) * pageSize)
    )
      fail(400, "VALIDATION", "Invalid pagination");
    const [total, data] = await Promise.all([
      logs.countDocuments(f),
      logs
        .find(f, { projection: { _id: 0, requestData: 0, responseData: 0 } })
        .sort({ createdAt: -1, integrationId: 1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .toArray(),
    ]);
    res.json({
      data: data.map(publicLog),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  });
  r.get("/integrations/history/:id", async (req, res) => {
    const row = await logs.findOne(
      { integrationId: id(req.params.id) },
      { projection: { _id: 0 } },
    );
    if (!row) fail(404, "NOT_FOUND", "Integration not found");
    send(res, publicLog(row));
  });
}
