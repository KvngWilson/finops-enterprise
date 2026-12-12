import { RISK_RULES, DEFAULT_THRESHOLDS, APPROVAL_STAGES, ACTORS, DEFAULT_POLICY, DEFAULT_APPROVAL_POLICY } from "../domain/risk-policy.js";
import { createRiskPreview } from "./risk-preview.js";
import { createRiskQueries } from "./risk-queries.js";
import { createRiskRepositories } from "../repositories/risk-repositories.js";
import { createRiskPolicyService } from "./risk-policy-service.js";
import { createRiskAssessmentService } from "./risk-assessment-service.js";
import { createWorkflowActors } from "./workflow-actors.js";
import { createRiskTransferCommands } from "./risk-transfer-commands.js";
import { createApprovalCommands } from "./approval-commands.js";

export function createRiskApprovalService(database) {
  const repositories = createRiskRepositories(database);
  const { db, riskPolicies: policies, riskAssessments: assessments, approvalPolicies,
    approvalWorkflows: workflows, approvalDecisions: decisions, workflowActors: actors } = repositories;
  const { actor, admin } = createWorkflowActors(repositories);
  const { activeRiskPolicy, ...policyCommands } = createRiskPolicyService({ ...repositories, admin });
  const { evaluateRisk } = createRiskAssessmentService(repositories);
  const transfers = createRiskTransferCommands({ ...repositories, activeRiskPolicy, evaluateRisk });
  const approvals = createApprovalCommands({ ...repositories, actor });
  async function initializeIndexes() {
    await policies.createIndex({ policyId: 1, version: 1 }, { unique: true });
    await policies.createIndex({ status: 1, currencies: 1, effectiveFrom: 1 });
    await policies.createIndex({ policyKey: 1 }, { unique: true });
    await assessments.createIndex({ assessmentId: 1 }, { unique: true });
    await assessments.createIndex({ transactionId: 1 }, { unique: true });
    await assessments.createIndex({ assessedAt: -1 });
    await assessments.createIndex({ riskLevel: 1, assessedAt: -1 });
    await approvalPolicies.createIndex({policyKey:1},{unique:true,partialFilterExpression:{policyKey:{$type:"string"}}});
    await approvalPolicies.createIndex(
      { policyId: 1, version: 1 },
      { unique: true },
    );
    await workflows.createIndex({ workflowId: 1 }, { unique: true });
    await workflows.createIndex({ transactionId: 1, status: 1 });
    await workflows.createIndex({ status: 1, currentStage: 1 });
    await workflows.createIndex({ status: 1, createdAt: -1 });
    await workflows.createIndex({status:1,dueAt:1});
    await workflows.createIndex({ transactionId: 1 }, { unique: true });
    await decisions.createIndex({ decisionId: 1 }, { unique: true });
    await decisions.createIndex({ workflowId: 1, stageNumber: 1 });
    await decisions.createIndex(
      { workflowId: 1, idempotencyKey: 1 },
      { unique: true },
    );
    await actors.createIndex({ actorId: 1 }, { unique: true });
    await actors.createIndex({ role: 1 });
  }
  async function seedDefaults() {
    await db.collection("approval_policy_locks").updateOne({_id:"activation"},{$setOnInsert:{revision:0}},{upsert:true});
    await db
      .collection("risk_policy_locks")
      .updateOne(
        { _id: "activation" },
        { $setOnInsert: { version: 0 } },
        { upsert: true },
      );
    await policies.updateOne(
      { policyId: DEFAULT_POLICY.policyId, version: 1 },
      { $setOnInsert: DEFAULT_POLICY },
      { upsert: true },
    );
    await approvalPolicies.updateOne(
      { policyId: DEFAULT_APPROVAL_POLICY.policyId, version: 1 },
      { $setOnInsert: DEFAULT_APPROVAL_POLICY },
      { upsert: true },
    );
    for (const actor of ACTORS)
      await actors.updateOne(
        { actorId: actor.actorId },
        { $setOnInsert: actor },
        { upsert: true },
      );
  }
  return {
    ...createRiskQueries(repositories),
    previewTransfer: createRiskPreview({...repositories,activeRiskPolicy,evaluateRisk}),
    ...policyCommands,
    ...transfers,
    ...approvals,
    initializeIndexes,
    seedDefaults,
    admin,
  };
}
export const defaultRiskConfiguration = {
  rules: RISK_RULES,
  thresholds: DEFAULT_THRESHOLDS,
  approvalStages: APPROVAL_STAGES,
  actors: ACTORS,
};
