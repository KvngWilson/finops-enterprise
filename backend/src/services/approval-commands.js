import { randomUUID } from "node:crypto";
import { fail } from "../domain/errors.js";
const iso = () => new Date().toISOString();

export function createApprovalCommands({
  db,
  transactions: txs,
  riskAssessments: assessments,
  approvalWorkflows: workflows,
  approvalDecisions: decisions,
  actor,
}) {
  async function requireApproval(t, session) {
    const id = t.transactionId;
    if (!t.riskAssessmentId || !t.approvalStatus)
      fail(
        409,
        "RISK_ASSESSMENT_REQUIRED",
        "Historical transactions without a recorded risk assessment are protected from execution.",
      );
    const assessment = await assessments.findOne(
      { assessmentId: t.riskAssessmentId, transactionId: id },
      { session },
    );
    if (
      !assessment ||
      assessment.riskScore !== t.riskScore ||
      assessment.riskLevel !== t.riskLevel ||
      assessment.approvalRequired !== t.approvalRequired
    )
      fail(
        409,
        "RISK_ASSESSMENT_INVALID",
        "The transaction does not match its authoritative risk assessment.",
      );
    if (assessment.approvalRequired) {
      if (t.approvalStatus !== "Approved" || !t.approvalWorkflowId)
        fail(
          409,
          "APPROVAL_REQUIRED",
          "The transaction requires approval before processing.",
        );
      const workflow = await workflows.findOne(
        {
          workflowId: t.approvalWorkflowId,
          transactionId: id,
          status: "Approved",
        },
        { session },
      );
      if (!workflow)
        fail(
          409,
          "APPROVAL_REQUIRED",
          "The required approval workflow is not approved.",
        );
    } else if (t.approvalStatus !== "NotRequired" || t.approvalWorkflowId) {
      fail(
        409,
        "APPROVAL_STATE_INVALID",
        "The transaction approval state is inconsistent with its risk assessment.",
      );
    }
  }

  async function submitDecision(workflowId, body) {
    const { actorId, decision, comments = "", idempotencyKey } = body ?? {};
    if (typeof actorId !== "string" || typeof comments !== "string")
      fail(400, "INVALID_DECISION", "actorId and comments must be strings.");
    if (!["Approved", "Rejected", "Escalated"].includes(decision))
      fail(
        400,
        "INVALID_DECISION",
        "Decision must be Approved, Rejected or Escalated.",
      );
    if (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.length < 8 ||
      idempotencyKey.length > 120
    )
      fail(
        400,
        "IDEMPOTENCY_REQUIRED",
        "An idempotencyKey of 1–128 characters is required.",
      );
    if (comments.length > 1000)
      fail(
        400,
        "INVALID_DECISION",
        "Comments must not exceed 1000 characters.",
      );
    if (decision === "Rejected" && (!comments || !comments.trim()))
      fail(
        400,
        "REJECTION_REASON_REQUIRED",
        "Rejection must include a reason.",
      );
    if (decision === "Escalated" && (!comments || !comments.trim()))
      fail(
        400,
        "ESCALATION_REASON_REQUIRED",
        "Escalation must include a reason.",
      );
    const workflowSnapshot = await workflows.findOne({ workflowId });
    const historical = await decisions.findOne({
      workflowId,
      idempotencyKey,
      actorId,
    });
    const a = await actor(
      actorId,
      historical?.actorRole ??
        workflowSnapshot?.requiredStages.find(
          (s) => s.stageNumber === workflowSnapshot.currentStage,
        )?.requiredRole,
    );
    const session = db.client.startSession();
    let output;
    try {
      await session.withTransaction(async () => {
        const duplicate = await decisions.findOne(
          { workflowId, idempotencyKey },
          { session },
        );
        if (duplicate) {
          if (
            duplicate.actorId !== actorId ||
            duplicate.decision !== decision ||
            duplicate.comments !== comments.slice(0, 1000) ||
            (decision === "Escalated" &&
              duplicate.destinationRole !==
                (body.destinationRole ??
                  (a.role === "OperationsReviewer"
                    ? "SeniorReviewer"
                    : "ComplianceReviewer")))
          )
            fail(
              409,
              "IDEMPOTENCY_CONFLICT",
              "The idempotency key was already used for a different decision.",
            );
          output = duplicate;
          return;
        }
        const w = await workflows.findOne({ workflowId }, { session });
        if (!w) fail(404, "NOT_FOUND", "Approval workflow not found.");
        if (!["Pending", "InReview", "Escalated"].includes(w.status))
          fail(409, "WORKFLOW_CLOSED", "Workflow no longer accepts decisions.");
        const stage = w.requiredStages.find(
          (s) => s.stageNumber === w.currentStage,
        );
        if (!stage || !["Pending", "InReview"].includes(stage.status))
          fail(409, "INVALID_STAGE", "There is no actionable stage.");
        if (stage.requiredRole !== a.role)
          fail(
            403,
            "ROLE_MISMATCH",
            `Current stage requires ${stage.requiredRole}.`,
          );
        const prior = await decisions.findOne(
          { workflowId, actorId, decision: { $in: ["Approved", "Rejected"] } },
          { session },
        );
        if (prior)
          fail(
            409,
            "ACTOR_ALREADY_REVIEWED",
            "A reviewer may decide only once per workflow.",
          );
        if (decision === "Escalated") {
          const allowedEscalations = {
            OperationsReviewer: ["SeniorReviewer"],
            SeniorReviewer: ["ComplianceReviewer"],
            ComplianceReviewer: [],
          };
          const destination =
            body.destinationRole ??
            (a.role === "OperationsReviewer"
              ? "SeniorReviewer"
              : "ComplianceReviewer");
          if (!allowedEscalations[a.role]?.includes(destination))
            fail(
              400,
              "INVALID_ESCALATION",
              "Escalation must move to the next higher review role.",
            );
          const record = {
            decisionId: randomUUID(),
            workflowId,
            transactionId: w.transactionId,
            stageNumber: w.currentStage,
            actorId,
            actorRole: a.role,
            decision: "Escalated",
            comments: String(comments).slice(0, 1000),
            destinationRole: destination,
            decidedAt: iso(),
            idempotencyKey,
          };
          await decisions.insertOne(record, { session });
          const escalatedStages = w.requiredStages.map((s) =>
            s.stageNumber === w.currentStage ? { ...s, status: "Pending" } : s,
          );
          const workflowUpdate = await workflows.updateOne(
            { workflowId, currentStage: w.currentStage, status: w.status },
            {
              $set: {
                status: "Escalated",
                requiredStages: escalatedStages,
                updatedAt: iso(),
                escalatedTo: destination,
              },
              $push: {
                escalations: {
                  actorId,
                  reason: comments,
                  destinationRole: destination,
                  createdAt: record.decidedAt,
                },
              },
            },
            { session },
          );
          if (workflowUpdate.matchedCount !== 1)
            fail(
              409,
              "WORKFLOW_CONFLICT",
              "Another request changed this workflow before escalation.",
            );
          const txUpdate = await txs.updateOne(
            { transactionId: w.transactionId },
            { $set: { approvalStatus: "Escalated", updatedAt: iso() } },
            { session },
          );
          if (txUpdate.matchedCount !== 1)
            fail(
              409,
              "TRANSACTION_CONFLICT",
              "The linked transaction could not be updated with the escalation.",
            );
          output = record;
          return;
        }
        const record = {
          decisionId: randomUUID(),
          workflowId,
          transactionId: w.transactionId,
          stageNumber: w.currentStage,
          actorId,
          actorRole: a.role,
          decision,
          comments: String(comments).slice(0, 1000),
          decidedAt: iso(),
          idempotencyKey,
        };
        await decisions.insertOne(record, { session });
        const stages = w.requiredStages.map((s) =>
          s.stageNumber === w.currentStage ? { ...s, status: decision } : s,
        );
        let status,
          next = w.currentStage;
        if (decision === "Rejected") status = "Rejected";
        else if (w.currentStage === stages.length) status = "Approved";
        else {
          status = "InReview";
          next = w.currentStage + 1;
          stages.find((s) => s.stageNumber === next).status = "Pending";
        }
        const updated = await workflows.updateOne(
          { workflowId, currentStage: w.currentStage, status: w.status },
          {
            $set: {
              requiredStages: stages,
              status,
              currentStage: next,
              updatedAt: iso(),
            },
          },
          { session },
        );
        if (updated.matchedCount !== 1)
          fail(
            409,
            "WORKFLOW_CONFLICT",
            "Another decision changed this workflow. Refresh and retry.",
          );
        const txUpdate = await txs.updateOne(
          { transactionId: w.transactionId, status: "Pending" },
          {
            $set: {
              approvalStatus: status,
              updatedAt: iso(),
              ...(status === "Rejected"
                ? {
                    status: "Rejected",
                    processedAt: iso(),
                    rejectionReason: comments,
                  }
                : {}),
            },
          },
          { session },
        );
        if (txUpdate.matchedCount !== 1)
          fail(
            409,
            "TRANSACTION_CONFLICT",
            "The linked transaction could not be updated with the approval decision.",
          );
        output = record;
      });
    } catch (error) {
      if (error.code === 11000) {
        const duplicate = await decisions.findOne({
          workflowId,
          idempotencyKey,
        });
        if (
          duplicate &&
          duplicate.actorId === actorId &&
          duplicate.decision === decision &&
          duplicate.comments === comments.slice(0, 1000) &&
          (decision !== "Escalated" ||
            duplicate.destinationRole ===
              (body.destinationRole ??
                (a.role === "OperationsReviewer"
                  ? "SeniorReviewer"
                  : "ComplianceReviewer")))
        )
          output = duplicate;
        else if (duplicate)
          fail(
            409,
            "IDEMPOTENCY_CONFLICT",
            "The idempotency key was already used for a different decision.",
          );
        else throw error;
      } else throw error;
    } finally {
      await session.endSession();
    }
    return output;
  }

  async function escalate(workflowId, body) {
    return submitDecision(workflowId, { ...body, decision: "Escalated" });
  }
  return { requireApproval, submitDecision, escalate };
}
