import { overdueFilter } from "../domain/approval-sla.js";
import { fail } from "../domain/errors.js";
import { aggregatePage, dateFilter } from "./risk-query-utils.js";

const escapeSearch = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function createRiskQueries({
  transactions: txs,
  riskAssessments: assessments,
  approvalPolicies,
  approvalWorkflows: workflows,
  approvalDecisions: decisions,
  workflowActors: actors,
}) {
  async function getWorkflow(id) {
    const w = await workflows.findOne({
      $or: [{ workflowId: id }, { transactionId: id }],
    });
    if (!w) fail(404, "NOT_FOUND", "Approval workflow not found.");
    const history = await decisions
      .find({ workflowId: w.workflowId })
      .sort({ decidedAt: 1 })
      .toArray();
    return {
      ...w,
      decisions: history,
      transaction: await txs.findOne({ transactionId: w.transactionId }),
    };
  }
  async function listWorkflows(q = {}) {
    const filter = {};
    if (q.queue === "true")
      filter.status = q.status ?? { $in: ["Pending", "InReview", "Escalated"] };
    else if (q.status) filter.status = q.status;
    if (q.overdue !== undefined && !["true", "false"].includes(q.overdue)) fail(400, "VALIDATION", "overdue must be true or false");
    if (q.overdue === "true") {
      filter.$and = [overdueFilter()];
    }
    const from = dateFilter(q.from, "from"),
      to = dateFilter(q.to, "to", true);
    if (from && to && from > to)
      fail(400, "INVALID_DATE_RANGE", "from must not follow to.");
    for (const key of ["minAmount", "maxAmount"])
      if (
        q[key] !== undefined &&
        (!Number.isSafeInteger(Number(q[key])) || Number(q[key]) < 0)
      )
        fail(
          400,
          "INVALID_AMOUNT",
          `${key} must be a non-negative integer in minor units.`,
        );
    if (
      q.minAmount !== undefined &&
      q.maxAmount !== undefined &&
      Number(q.minAmount) > Number(q.maxAmount)
    )
      fail(400, "INVALID_AMOUNT_RANGE", "minAmount must not exceed maxAmount.");
    if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    const pipeline = [{ $match: filter }, {
      $lookup: {
        from: txs.collectionName,
        localField: "transactionId", foreignField: "transactionId",
        pipeline: [{ $project: { referenceNumber: 1, amountMinor: 1, currency: 1, riskLevel: 1, riskScore: 1, status: 1, approvalStatus: 1 } }],
        as: "transaction",
      },
    }, { $set: { transaction: { $ifNull: [{ $arrayElemAt: ["$transaction", 0] }, null] } } }];
    if (q.riskLevel) pipeline.push({ $match: { "transaction.riskLevel": q.riskLevel } });
    if (q.role) pipeline.push({ $match: { $expr: { $eq: [
      { $let: { vars: { stage: { $arrayElemAt: [{ $filter: { input: "$requiredStages", as: "stage", cond: { $eq: ["$$stage.stageNumber", "$currentStage"] } } }, 0] } }, in: "$$stage.requiredRole" } },
      { $literal: q.role },
    ] } } });
    if (q.search) pipeline.push({ $match: { "transaction.referenceNumber": { $regex: escapeSearch(q.search), $options: "i" } } });
    for (const [key, op] of [["minAmount", "$gte"], ["maxAmount", "$lte"]]) {
      if (q[key] !== undefined) pipeline.push({ $match: { $expr: { [op]: [{ $ifNull: ["$transaction.amountMinor", 0] }, Number(q[key])] } } });
    }
    const direction = q.order === "asc" ? 1 : -1;
    const field = new Map([["createdAt", "createdAt"], ["updatedAt", "updatedAt"], ["amount", "transaction.amountMinor"], ["riskScore", "transaction.riskScore"]]).get(q.sort) ?? "updatedAt";
    // Missing numeric transaction fields sort as zero, as in the previous read model.
    if (["amount", "riskScore"].includes(q.sort)) {
      pipeline.push({ $set: { __pageSort: { $ifNull: [`$${field}`, 0] } } });
      const result = await aggregatePage(workflows, pipeline, { __pageSort: direction, _id: direction }, q);
      return { ...result, data: result.data.map(({ __pageSort, ...row }) => row) };
    }
    return aggregatePage(workflows, pipeline, { [field]: direction, _id: direction }, q);
  }
  async function listAssessments(q = {}) {
    const filter = {};
    if (q.riskLevel) filter.riskLevel = q.riskLevel;
    if (q.transactionId) filter.transactionId = q.transactionId;
    if (q.minScore !== undefined || q.maxScore !== undefined)
      filter.riskScore = {
        ...(q.minScore !== undefined ? { $gte: Number(q.minScore) } : {}),
        ...(q.maxScore !== undefined ? { $lte: Number(q.maxScore) } : {}),
      };
    const from = dateFilter(q.from, "from"),
      to = dateFilter(q.to, "to", true);
    if (from && to && from > to)
      fail(400, "INVALID_DATE_RANGE", "from must not follow to.");
    if (from || to)
      filter.assessedAt = {
        ...(from ? { $gte: from } : {}),
        ...(to ? { $lte: to } : {}),
      };
    for (const key of ["minScore", "maxScore"])
      if (
        q[key] !== undefined &&
        (!Number.isInteger(Number(q[key])) ||
          Number(q[key]) < 0 ||
          Number(q[key]) > 100)
      )
        fail(400, "INVALID_SCORE", `${key} must be an integer from 0 to 100.`);
    if (
      q.minScore !== undefined &&
      q.maxScore !== undefined &&
      Number(q.minScore) > Number(q.maxScore)
    )
      fail(400, "INVALID_SCORE_RANGE", "minScore must not exceed maxScore.");
    const sort =
      q.sort === "riskScore"
        ? { riskScore: -1, assessedAt: -1 }
        : { assessedAt: -1 };
    const pipeline = [{ $match: filter }];
    if (q.search) pipeline.push({ $lookup: {
      from: txs.collectionName, localField: "transactionId", foreignField: "transactionId",
      pipeline: [{ $match: { referenceNumber: { $regex: escapeSearch(q.search), $options: "i" } } }, { $project: { _id: 1 } }],
      as: "__matchingTransaction",
    } }, { $match: { "__matchingTransaction.0": { $exists: true } } }, { $unset: "__matchingTransaction" });
    return aggregatePage(assessments, pipeline, { ...sort, _id: -1 }, q);
  }
  async function getAssessment(id) {
    const a = await assessments.findOne({
      $or: [{ assessmentId: id }, { transactionId: id }],
    });
    if (!a) fail(404, "NOT_FOUND", "Risk assessment not found.");
    return a;
  }
  async function dashboard() {
    const [risk, workflow, transactionCount] = await Promise.all([
      assessments.find({}).toArray(),
      workflows.find({}).toArray(),
      txs.countDocuments({}),
    ]);
    const byLevel = Object.fromEntries(
      ["Low", "Medium", "High", "Critical"].map((x) => [
        x,
        risk.filter((r) => r.riskLevel === x).length,
      ]),
    );
    return {
      totalAssessments: risk.length,
      byRiskLevel: byLevel,
      dailyTrend: Object.fromEntries(
        Array.from({ length: 14 }, (_, i) => {
          const d = new Date();
          d.setUTCDate(d.getUTCDate() - 13 + i);
          const day = d.toISOString().slice(0, 10);
          return [
            day,
            risk.filter((a) => String(a.assessedAt).slice(0, 10) === day)
              .length,
          ];
        }),
      ),
      highAndCritical: byLevel.High + byLevel.Critical,
      approvalsByRiskLevel: Object.fromEntries(
        ["Low", "Medium", "High", "Critical"].map((level) => [
          level,
          workflow.filter(
            (w) =>
              ["Pending", "InReview", "Escalated"].includes(w.status) &&
              risk.some(
                (a) =>
                  a.assessmentId === w.assessmentId && a.riskLevel === level,
              ),
          ).length,
        ]),
      ),
      pendingApprovals: workflow.filter((w) =>
        ["Pending", "InReview", "Escalated"].includes(w.status),
      ).length,
      rejectedWorkflows: workflow.filter((w) => w.status === "Rejected").length,
      approvedWorkflows: workflow.filter((w) => w.status === "Approved").length,
      totalTransactions: transactionCount,
      recentAssessments: risk
        .filter((a) => ["High", "Critical"].includes(a.riskLevel))
        .sort((a, b) => b.assessedAt.localeCompare(a.assessedAt))
        .slice(0, 8),
    };
  }
  async function listApprovalPolicies() {
    return approvalPolicies
      .find(
        {},
        {
          projection: {
            _id: 0,
            policyId: 1,
            policyKey: 1,
            description: 1,
            slaMinutes: 1,
            activatedBy: 1,
            createdBy: 1,
            version: 1,
            name: 1,
            status: 1,
            routes: 1,
            createdAt: 1,
            updatedAt: 1,
          },
        },
      )
      .sort({ version: -1 })
      .toArray();
  }
  async function approvalDashboard() {
    const rows = await workflows.find({}).toArray(),
      history = await decisions
        .find({})
        .sort({ decidedAt: -1 })
        .limit(10)
        .toArray();
    const counts = Object.fromEntries(
      [
        "Pending",
        "InReview",
        "Approved",
        "Rejected",
        "Escalated",
        "Cancelled",
      ].map((s) => [s, rows.filter((w) => w.status === s).length]),
    );
    const completed = rows
      .filter((w) => w.status === "Approved" && w.updatedAt && w.createdAt)
      .map((w) => Date.parse(w.updatedAt) - Date.parse(w.createdAt));
    const pendingIds = rows
      .filter((w) => ["Pending", "InReview", "Escalated"].includes(w.status))
      .map((w) => w.transactionId);
    const highRiskPending = await txs.countDocuments({
      transactionId: { $in: pendingIds },
      riskLevel: { $in: ["High", "Critical"] },
    });
    return {
      ...counts,
      totalWorkflows: rows.length,
      highRiskPending,
      overdue: await workflows.countDocuments(overdueFilter()),
      averageCompletionMs: completed.length
        ? Math.round(completed.reduce((a, b) => a + b, 0) / completed.length)
        : 0,
      recentDecisions: history,
    };
  }
  async function listActors() {
    return (
      await actors.find({ active: true }).sort({ name: 1 }).toArray()
    ).map(({ actorId, name, role }) => ({ actorId, name, role }));
  }
  async function decisionsFor(id) {
    return decisions
      .find({ $or: [{ workflowId: id }, { transactionId: id }] })
      .sort({ decidedAt: 1 })
      .toArray();
  }
  return {
    getWorkflow,
    listWorkflows,
    listAssessments,
    getAssessment,
    dashboard,
    listApprovalPolicies,
    approvalDashboard,
    listActors,
    decisionsFor,
  };
}
