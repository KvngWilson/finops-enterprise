// Reserved system roles enforce the authorization matrix.
const staffRead = [
  "clients.read",
  "accounts.read",
  "transactions.read",
  "risk.assessments.read",
  "risk.policies.read",
  "approvals.read",
];
const admin = [
  "users.read",
  "users.create",
  "users.update",
  "users.status",
  "users.roles",
  "users.mfa-policy",
  "roles.read",
  "roles.create",
  "roles.update",
  "permissions.read",
  "permissions.assign",
  "dashboard.read",
  "clients.create",
  "clients.update",
  "accounts.create",
  "accounts.update",
  "documents.read",
  "documents.create",
  "risk.policies.create",
  "risk.policies.update",
  "risk.policies.activate",
  "risk.cases.assign",
  "risk.alerts.acknowledge",
  "approvals.policies.manage",
  "audit.read",
];
export const rolePermissions = {
  "System Administrator": [...staffRead, ...admin],
  Manager: [
    ...staffRead,
    "dashboard.read",
    "transactions.process",
    "documents.read",
    "documents.create",
    "audit.read",
  ],
  "Operations Reviewer": [
    ...staffRead,
    "approvals.medium.decide",
    "approvals.high.stage1",
    "approvals.escalate",
  ],
  "Senior Reviewer": [
    ...staffRead,
    "approvals.high.stage2",
    "approvals.critical.stage1",
    "approvals.escalate",
  ],
  "Compliance Reviewer": [
    ...staffRead,
    "approvals.critical.stage2",
    "audit.read",
  ],
  "Risk Analyst": [...staffRead, "risk.cases.manage", "risk.alerts.acknowledge", "audit.read"],
  Auditor: [...staffRead, "audit.read", "documents.read"],
  Customer: [
    "accounts.own.read",
    "transactions.own.read",
    "transactions.own.create",
  ],
};
// Reporting and integration permissions are explicit and additive to the eight reserved roles.
const reportGrants = {
  "System Administrator": ["integrations", "transactions"],
  Manager: [
    "financial",
    "transactions",
    "clients",
    "risk",
    "approvals",
    "integrations",
  ],
  "Operations Reviewer": ["transactions", "approvals", "integrations"],
  "Senior Reviewer": ["transactions", "approvals", "risk"],
  "Compliance Reviewer": ["risk", "approvals"],
  "Risk Analyst": ["risk"],
  Auditor: [
    "financial",
    "transactions",
    "clients",
    "risk",
    "approvals",
    "integrations",
  ],
  Customer: ["financial", "transactions"],
};
for (const [role, types] of Object.entries(reportGrants))
  rolePermissions[role].push(
    "reports.overview",
    ...types.map((t) => "reports." + t),
  );
for (const role of [
  "System Administrator",
  "Manager",
  "Operations Reviewer",
  "Auditor",
])
  rolePermissions[role].push("integrations.read");
rolePermissions["System Administrator"].push(
  "integrations.configure",
  "integrations.test",
);
rolePermissions.Manager.push("integrations.verify");
rolePermissions["System Administrator"].push("integrations.verify");
export const reviewerRoles = {
  "Operations Reviewer": "OperationsReviewer",
  "Senior Reviewer": "SeniorReviewer",
  "Compliance Reviewer": "ComplianceReviewer",
};
export const stagePermission = (level, stage) =>
  ({
    Medium: { 1: "approvals.medium.decide" },
    High: { 1: "approvals.high.stage1", 2: "approvals.high.stage2" },
    Critical: {
      1: "approvals.critical.stage1",
      2: "approvals.critical.stage2",
    },
  })[level]?.[stage];
export const allowedStage = (roles, level, stage) =>
  !!stagePermission(level, stage) &&
  roles.some((r) =>
    rolePermissions[r]?.includes(stagePermission(level, stage)),
  );
export const allPermissions = [
  ...new Set(Object.values(rolePermissions).flat()),
];
// Only non-administrative, non-approval permissions are editable in custom roles.
export const editablePermission = (p) =>
  allPermissions.includes(p) &&
  !/^integrations\.(?!read$)|^reports\.|^users\.|^roles\.|^permissions\.|\.own\.|^approvals\.(?!read$)|^risk\.policies\.(?!read$)|^risk\.cases\.assign$|^risk\.alerts\.acknowledge$|^documents\.create$|^accounts\.update$/.test(
    p,
  );
