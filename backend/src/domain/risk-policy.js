import { fail } from "./errors.js";
const iso = () => new Date().toISOString();
export const RISK_RULES = [
  {
    ruleId: "RISK-001",
    description:
      "Transfer amount is at least 10,000 in the transaction currency",
    points: 15,
    type: "amount",
    thresholdMajor: 10000,
  },
  {
    ruleId: "RISK-002",
    description:
      "Transfer amount is at least 50,000 in the transaction currency",
    points: 20,
    type: "amount",
    thresholdMajor: 50000,
  },
  {
    ruleId: "RISK-003",
    description:
      "Transfer amount is at least 100,000 in the transaction currency",
    points: 25,
    type: "amount",
    thresholdMajor: 100000,
  },
  {
    ruleId: "RISK-004",
    description:
      "At least five completed outgoing transfers in the preceding 24 hours",
    points: 15,
    type: "count",
    threshold: 5,
  },
  {
    ruleId: "RISK-005",
    description:
      "Completed outgoing transfer volume in the preceding 24 hours is at least 100,000",
    points: 20,
    type: "volume",
    thresholdMajor: 100000,
  },
  {
    ruleId: "RISK-006",
    description: "Transfer amount exceeds 50% of the source account balance",
    points: 15,
    type: "balanceRatio",
    threshold: 0.5,
  },
  {
    ruleId: "RISK-007",
    description: "Source client status is not Active",
    points: 30,
    type: "sourceClientStatus",
  },
  {
    ruleId: "RISK-008",
    description: "Destination client status is not Active",
    points: 30,
    type: "destinationClientStatus",
  },
];
export const DEFAULT_THRESHOLDS = [
  { level: "Low", min: 0, max: 24, approvalRequired: false },
  { level: "Medium", min: 25, max: 49, approvalRequired: true },
  { level: "High", min: 50, max: 74, approvalRequired: true },
  { level: "Critical", min: 75, max: 100, approvalRequired: true },
];
export const APPROVAL_STAGES = {
  Low: [],
  Medium: ["OperationsReviewer"],
  High: ["OperationsReviewer", "SeniorReviewer"],
  Critical: ["SeniorReviewer", "ComplianceReviewer"],
};
export const ACTORS = [
  {
    actorId: "ACTOR-OLIVIA-CHEN",
    name: "Olivia Chen",
    role: "OperationsReviewer",
    active: true,
  },
  {
    actorId: "ACTOR-DANIEL-BROOKS",
    name: "Daniel Brooks",
    role: "SeniorReviewer",
    active: true,
  },
  {
    actorId: "ACTOR-PRIYA-SHAH",
    name: "Priya Shah",
    role: "ComplianceReviewer",
    active: true,
  },
  {
    actorId: "ACTOR-MORGAN-LEE",
    name: "Morgan Lee",
    role: "PolicyAdministrator",
    active: true,
  },
  {
    actorId: "ACTOR-AVERY-PATEL",
    name: "Avery Patel",
    role: "SeniorReviewer",
    active: true,
  },
  {
    actorId: "ACTOR-SOFIA-RIVERA",
    name: "Sofia Rivera",
    role: "ComplianceReviewer",
    active: true,
  },
];
export const DEFAULT_POLICY = {
  policyKey: "default-risk-v1",
  policyId: "RISK-POLICY-DEFAULT-CAD-USD",
  version: 1,
  name: "Default Transfer Risk Policy",
  description:
    "Default additive risk scoring policy for CAD and USD transfers.",
  currencies: ["CAD", "USD"],
  status: "Active",
  effectiveFrom: iso(),
  effectiveTo: null,
  thresholds: DEFAULT_THRESHOLDS,
  rules: RISK_RULES,
  createdAt: iso(),
  updatedAt: iso(),
  createdBy: "SYSTEM",
};
export const DEFAULT_APPROVAL_POLICY = {
  policyId: "APPROVAL-POLICY-DEFAULT",
  version: 1,
  name: "Default Risk Approval Routing",
  status: "Active",
  routes: APPROVAL_STAGES,
  createdAt: iso(),
  updatedAt: iso(),
  createdBy: "SYSTEM",
};

export function validateThresholds(thresholds) {
  if (!Array.isArray(thresholds) || thresholds.length !== 4)
    fail(400, "INVALID_POLICY", "Exactly four risk thresholds are required.");
  const sorted = [...thresholds].sort((a, b) => a.min - b.min);
  let next = 0;
  for (const t of sorted) {
    if (
      !Number.isInteger(t.min) ||
      !Number.isInteger(t.max) ||
      t.min !== next ||
      t.max < t.min ||
      t.max > 100 ||
      t.level !== ["Low", "Medium", "High", "Critical"][sorted.indexOf(t)] ||
      t.approvalRequired !== (t.level !== "Low")
    )
      fail(
        400,
        "INVALID_POLICY",
        "Thresholds must cover 0–100 without gaps or overlaps.",
      );
    next = t.max + 1;
  }
  if (
    sorted.some(
      (t, i) =>
        t.min !== DEFAULT_THRESHOLDS[i].min ||
        t.max !== DEFAULT_THRESHOLDS[i].max,
    )
  )
    fail(
      400,
      "INVALID_POLICY",
      "The risk policy fixes mandatory risk bands at 0–24, 25–49, 50–74, 75–100.",
    );
  if (next !== 101)
    fail(
      400,
      "INVALID_POLICY",
      "Thresholds must cover the complete 0–100 score range.",
    );
}
export function validateRules(rules) {
  if (!Array.isArray(rules) || rules.length < 8)
    fail(
      400,
      "INVALID_POLICY",
      "All eight default risk rules must be configured.",
    );
  const ids = new Set();
  for (const r of rules) {
    if (
      !r.ruleId ||
      ids.has(r.ruleId) ||
      !Number.isInteger(r.points) ||
      r.points < 0 ||
      r.points > 100
    )
      fail(
        400,
        "INVALID_POLICY",
        "Each rule needs a unique ID and integer points from 0 to 100.",
      );
    if (!RISK_RULES.some((required) => required.ruleId === r.ruleId))
      fail(400, "INVALID_POLICY", `Unsupported risk rule ${r.ruleId}.`);
    if (
      ["RISK-001", "RISK-002", "RISK-003", "RISK-005"].includes(r.ruleId) &&
      !(
        (Number.isFinite(r.thresholdMajor) && r.thresholdMajor > 0) ||
        (Number.isSafeInteger(r.thresholdMinor) && r.thresholdMinor > 0)
      )
    )
      fail(
        400,
        "INVALID_POLICY",
        `${r.ruleId} requires a positive major- or minor-unit threshold.`,
      );
    if (
      r.ruleId === "RISK-004" &&
      (!Number.isInteger(r.threshold) || r.threshold < 1)
    )
      fail(
        400,
        "INVALID_POLICY",
        "RISK-004 requires a positive transaction-count threshold.",
      );
    if (
      r.ruleId === "RISK-006" &&
      !(typeof r.threshold === "number" && r.threshold >= 0 && r.threshold <= 1)
    )
      fail(
        400,
        "INVALID_POLICY",
        "RISK-006 threshold must be a ratio from 0 to 1.",
      );
    ids.add(r.ruleId);
  }
  for (const r of RISK_RULES)
    if (!ids.has(r.ruleId))
      fail(400, "INVALID_POLICY", `Missing required rule ${r.ruleId}.`);
}
export function stageList(level, routes = APPROVAL_STAGES) {
  const roles = routes[level] ?? APPROVAL_STAGES[level] ?? [];
  if (!Array.isArray(roles))
    fail(
      500,
      "INVALID_APPROVAL_POLICY",
      `Approval route for ${level} must be an array.`,
    );
  const expectedStages = { Low: 0, Medium: 1, High: 2, Critical: 2 };
  if (
    roles.length !== expectedStages[level] ||
    roles.some((r, i) => r !== APPROVAL_STAGES[level][i])
  )
    fail(
      500,
      "INVALID_APPROVAL_POLICY",
      `Approval route for ${level} must contain ${expectedStages[level]} stage(s).`,
    );
  const validRoles = [
    "OperationsReviewer",
    "SeniorReviewer",
    "ComplianceReviewer",
  ];
  if (roles.some((role) => !validRoles.includes(role)))
    fail(
      500,
      "INVALID_APPROVAL_POLICY",
      `Approval route for ${level} contains an unsupported role.`,
    );
  return roles.map((role, i) => ({
    stageNumber: i + 1,
    requiredRole: role,
    status: i === 0 ? "Pending" : "Waiting",
  }));
}
