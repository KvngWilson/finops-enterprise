import { randomUUID } from "node:crypto";
import { fail } from "../domain/errors.js";
import { workflowDeadline } from "../domain/approval-sla.js";
import { stageList } from "../domain/risk-policy.js";
const iso = () => new Date().toISOString();
function validateTransfer(body) {
  body = body ?? {};
  const allowed = [
    "sourceAccountId",
    "destinationAccountId",
    "amountMinor",
    "currency",
    "description",
    "idempotencyKey",
  ];
  for (const k of Object.keys(body ?? {}))
    if (!allowed.includes(k))
      fail(400, "INVALID_FIELD", `${k} is not supported.`);
  if (
    typeof body.sourceAccountId !== "string" ||
    typeof body.destinationAccountId !== "string" ||
    body.sourceAccountId === body.destinationAccountId
  )
    fail(
      400,
      "INVALID_TRANSFER",
      "Distinct source and destination accounts are required.",
    );
  if (!Number.isSafeInteger(body.amountMinor) || body.amountMinor <= 0)
    fail(
      400,
      "INVALID_TRANSFER",
      "amountMinor must be a positive integer in minor units.",
    );
  if (!["CAD", "USD"].includes(body.currency))
    fail(400, "INVALID_TRANSFER", "Currency must be CAD or USD.");
  if (typeof body.description !== "string" || body.description.length > 500)
    fail(
      400,
      "INVALID_TRANSFER",
      "Description must be at most 500 characters.",
    );
  if (
    typeof body.idempotencyKey !== "string" ||
    body.idempotencyKey.trim().length < 1 ||
    body.idempotencyKey.length > 128
  )
    fail(
      400,
      "INVALID_TRANSFER",
      "An idempotencyKey of 1–128 characters is required.",
    );
}
async function getClient(clients, account, session) {
  return account
    ? clients.findOne({ clientId: account.clientId }, { session })
    : null;
}


export function createRiskTransferCommands({
  db,
  transactions: txs,
  accounts,
  clients,
  riskAssessments: assessments,
  approvalPolicies,
  approvalWorkflows: workflows,
  activeRiskPolicy,
  evaluateRisk,
}) {
  async function initiateTransfer(body) {
    validateTransfer(body);
    const existing = await txs.findOne({ idempotencyKey: body.idempotencyKey });
    if (existing) {
      const same =
        existing.sourceAccountId === body.sourceAccountId &&
        existing.destinationAccountId === body.destinationAccountId &&
        existing.amountMinor === body.amountMinor &&
        existing.currency === body.currency &&
        existing.description === body.description.trim();
      if (!same)
        fail(
          409,
          "IDEMPOTENCY_CONFLICT",
          "The transfer idempotency key was already used with different transaction details.",
        );
      return { record: existing, replayed: true };
    }
    const session = db.client.startSession();
    let result,
      replayed = false;
    try {
      await session.withTransaction(async () => {
        const source = await accounts.findOne(
          { accountId: body.sourceAccountId },
          { session },
        );
        const destination = await accounts.findOne(
          { accountId: body.destinationAccountId },
          { session },
        );
        if (!source || !destination)
          fail(
            404,
            "ACCOUNT_NOT_FOUND",
            "Source or destination account not found.",
          );
        const sc = await getClient(clients, source, session);
        const dc = await getClient(clients, destination, session);
        if (!sc || !dc)
          fail(
            409,
            "CLIENT_CONTEXT_MISSING",
            "Both account owners must exist.",
          );
        const stamp = iso(),
          transaction = {
            transactionId: randomUUID(),
            referenceNumber: `TXN-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`,
            sourceAccountId: source.accountId,
            destinationAccountId: destination.accountId,
            amountMinor: body.amountMinor,
            currency: body.currency,
            transactionType: "Transfer",
            description: body.description.trim(),
            status: "Pending",
            createdAt: stamp,
            updatedAt: stamp,
            processedAt: null,
            rejectionReason: null,
            idempotencyKey: body.idempotencyKey,
            origin: "RiskWorkflow",
          };
        const policy = await activeRiskPolicy(body.currency, session);
        const assessment = await evaluateRisk(
          transaction,
          source,
          destination,
          sc,
          dc,
          policy,
          session,
        );
        const ap = await approvalPolicies.findOne(
          { status: "Active" },
          { session },
        );
        if (!ap)
          fail(
            503,
            "APPROVAL_POLICY_UNAVAILABLE",
            "No active approval policy is configured.",
          );
        const stages = stageList(assessment.riskLevel, ap.routes);
        const workflow = stages.length
          ? {
              workflowId: randomUUID(),
              transactionId: transaction.transactionId,
              assessmentId: assessment.assessmentId,
              approvalPolicyId: ap.policyId,
              approvalPolicyVersion: ap.version,
              status: "Pending",
              currentStage: 1,
              requiredStages: stages,
              ...workflowDeadline(ap,assessment.riskLevel,stamp),
              createdAt: stamp,
              updatedAt: stamp,
              escalations: [],
            }
          : null;
        Object.assign(transaction, {
          riskAssessmentId: assessment.assessmentId,
          riskScore: assessment.riskScore,
          riskLevel: assessment.riskLevel,
          approvalRequired: assessment.approvalRequired,
          approvalWorkflowId: workflow?.workflowId ?? null,
          approvalStatus: workflow ? "Pending" : "NotRequired",
        });
        await assessments.insertOne(assessment, { session });
        if (workflow) await workflows.insertOne(workflow, { session });
        await txs.insertOne(transaction, { session });
        result = transaction;
      });
    } catch (error) {
      if (error.code === 11000) {
        const duplicate = await txs.findOne({
          idempotencyKey: body.idempotencyKey,
        });
        if (duplicate) {
          const same =
            duplicate.sourceAccountId === body.sourceAccountId &&
            duplicate.destinationAccountId === body.destinationAccountId &&
            duplicate.amountMinor === body.amountMinor &&
            duplicate.currency === body.currency &&
            duplicate.description === body.description.trim();
          if (same) {
            result = duplicate;
            replayed = true;
          } else
            fail(
              409,
              "IDEMPOTENCY_CONFLICT",
              "The transfer idempotency key was already used with different transaction details.",
            );
        } else throw error;
      } else throw error;
    } finally {
      await session.endSession();
    }
    return { record: result, replayed };
  }
  return { initiateTransfer };
}
