import { randomUUID } from "node:crypto";
import { fail } from "../domain/errors.js";
import { RISK_RULES, DEFAULT_THRESHOLDS, validateThresholds, validateRules } from "../domain/risk-policy.js";
import { aggregatePage } from "./risk-query-utils.js";
const iso = () => new Date().toISOString();

export function createRiskPolicyService({
  db,
  riskPolicies: policies,
  admin,
}) {
  async function activeRiskPolicy(currency, session) {
    const policy = await policies.findOne(
      {
        status: "Active",
        currencies: currency,
        effectiveFrom: { $lte: iso() },
        $or: [{ effectiveTo: null }, { effectiveTo: { $gt: iso() } }],
      },
      { session },
    );
    if (!policy)
      fail(
        503,
        "RISK_POLICY_UNAVAILABLE",
        `No active risk policy is configured for ${currency}.`,
      );
    return policy;
  }
  async function listPolicies(q = {}) {
    return aggregatePage(policies, [{ $match: {
      ...(q.status ? { status: q.status } : {}),
      ...(q.policyId ? { policyId: q.policyId } : {}),
    } }], { policyId: 1, version: -1, _id: 1 }, q);
  }
  async function getPolicy(id) {
    const p =
      (await policies.findOne({ policyKey: id })) ??
      (await policies
        .find({ policyId: id })
        .sort({ version: -1 })
        .limit(1)
        .next());
    if (!p) fail(404, "NOT_FOUND", "Risk policy not found.");
    return p;
  }
  async function createPolicy(body, actorId) {
    await admin(actorId);
    if (
      body.policyId !== undefined &&
      (typeof body.policyId !== "string" ||
        !/^[A-Z0-9][A-Z0-9_-]{2,79}$/.test(body.policyId))
    )
      fail(400, "INVALID_POLICY", "Invalid policy ID.");
    const base = await policies
      .find({ policyId: body.policyId ?? "RISK-POLICY-CUSTOM" })
      .sort({ version: -1 })
      .limit(1)
      .next();
    const version = (base?.version ?? 0) + 1,
      policyId = body.policyId ?? "RISK-POLICY-CUSTOM";
    const rules = body.rules ?? RISK_RULES,
      thresholds = body.thresholds ?? DEFAULT_THRESHOLDS;
    validateRules(rules);
    validateThresholds(thresholds);
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim()
        : `Risk Policy ${version}`;
    if (
      typeof policyId !== "string" ||
      !/^[A-Z0-9][A-Z0-9_-]{2,79}$/.test(policyId)
    )
      fail(
        400,
        "INVALID_POLICY",
        "Policy ID must use 3–80 uppercase letters, digits, hyphens or underscores.",
      );
    const p = {
      policyKey: randomUUID(),
      policyId,
      version,
      name,
      description: typeof body.description === "string" ? body.description : "",
      currencies: body.currencies ?? ["CAD", "USD"],
      status: "Draft",
      effectiveFrom: null,
      effectiveTo: null,
      rules,
      thresholds,
      createdAt: iso(),
      updatedAt: iso(),
      createdBy: actorId,
    };
    if (
      !Array.isArray(p.currencies) ||
      !p.currencies.length ||
      new Set(p.currencies).size !== p.currencies.length ||
      p.currencies.some((x) => !["CAD", "USD"].includes(x))
    )
      fail(400, "INVALID_POLICY", "Currencies must contain CAD and/or USD.");
    await policies.insertOne(p);
    return p;
  }
  async function updatePolicy(id, body, actorId) {
    await admin(actorId);
    const allowed = [
      "actorId",
      "name",
      "description",
      "currencies",
      "rules",
      "thresholds",
    ];
    for (const key of Object.keys(body ?? {}))
      if (!allowed.includes(key))
        fail(400, "INVALID_POLICY", `Unsupported policy field: ${key}.`);
    const p = await getPolicy(id);
    if (p.status !== "Draft")
      fail(
        409,
        "POLICY_IMMUTABLE",
        "Only draft policy versions can be edited.",
      );
    const rules = body.rules ?? p.rules,
      thresholds = body.thresholds ?? p.thresholds;
    validateRules(rules);
    validateThresholds(thresholds);
    const currencies = body.currencies ?? p.currencies;
    if (
      !Array.isArray(currencies) ||
      !currencies.length ||
      new Set(currencies).size !== currencies.length ||
      currencies.some((x) => !["CAD", "USD"].includes(x))
    )
      fail(400, "INVALID_POLICY", "Currencies must contain CAD and/or USD.");
    const patch = {
      ...body,
      currencies,
      rules,
      thresholds,
      updatedAt: iso(),
      updatedBy: actorId,
    };
    delete patch._id;
    delete patch.policyId;
    delete patch.version;
    delete patch.status;
    delete patch.actorId;
    const updated = await policies.updateOne(
      { _id: p._id, status: "Draft" },
      { $set: patch },
    );
    if (!updated.matchedCount)
      fail(409, "POLICY_IMMUTABLE", "Policy is no longer a draft.");
    return policies.findOne({ _id: p._id });
  }
  async function activatePolicy(id, actorId) {
    await admin(actorId);
    const p = await getPolicy(id);
    if (p.status !== "Draft")
      fail(
        409,
        "POLICY_IMMUTABLE",
        "Only draft policy versions can be activated.",
      );
    validateRules(p.rules);
    validateThresholds(p.thresholds);
    const session = db.client.startSession();
    try {
      await session.withTransaction(async () => {
        await db
          .collection("risk_policy_locks")
          .updateOne(
            { _id: "activation" },
            { $inc: { version: 1 } },
            { session },
          );
        const fresh = await policies.findOne(
          { _id: p._id, status: "Draft", updatedAt: p.updatedAt },
          { session },
        );
        if (!fresh)
          fail(409, "POLICY_CONFLICT", "Draft changed; reload and retry.");
        const supersededAt = iso();
        const displaced = await policies
          .find(
            {
              status: "Active",
              currencies: { $in: p.currencies },
              _id: { $ne: p._id },
            },
            { session },
          )
          .toArray();
        for (const previous of displaced) {
          const remaining = previous.currencies.filter(
            (currency) => !p.currencies.includes(currency),
          );
          await policies.updateOne(
            { _id: previous._id, status: "Active" },
            {
              $set: {
                status: "Superseded",
                effectiveTo: supersededAt,
                updatedAt: supersededAt,
              },
            },
            { session },
          );
          if (remaining.length) {
            const latest = await policies
              .find({ policyId: previous.policyId }, { session })
              .sort({ version: -1 })
              .limit(1)
              .next();
            const retained = {
              ...previous,
              _id: undefined,
              policyKey: randomUUID(),
              version: (latest?.version ?? previous.version) + 1,
              currencies: remaining,
              status: "Active",
              effectiveFrom: supersededAt,
              effectiveTo: null,
              createdAt: supersededAt,
              updatedAt: supersededAt,
              createdBy: "SYSTEM",
              supersedesVersion: previous.version,
            };
            delete retained._id;
            await policies.insertOne(retained, { session });
          }
        }
        await policies.updateOne(
          { _id: p._id, status: "Draft" },
          {
            $set: {
              status: "Active",
              effectiveFrom: iso(),
              effectiveTo: null,
              updatedAt: iso(),
              activatedBy: actorId,
            },
          },
          { session },
        );
      });
    } finally {
      await session.endSession();
    }
    return policies.findOne({ _id: p._id });
  }
  return { activeRiskPolicy, listPolicies, getPolicy, createPolicy, updatePolicy, activatePolicy };
}
