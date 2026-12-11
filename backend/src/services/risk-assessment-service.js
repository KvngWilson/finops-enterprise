import { randomUUID } from "node:crypto";
import { fail } from "../domain/errors.js";
import { evaluateRiskPolicy } from "../domain/risk-engine.js";
const iso = () => new Date().toISOString();

export function createRiskAssessmentService({
  transactions: txs,
}) {
  async function evaluateRisk(
    transaction,
    source,
    destination,
    sourceClient,
    destinationClient,
    policy,
    session,
  ) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const history = await txs
      .find(
        {
          sourceAccountId: source.accountId,
          currency: transaction.currency,
          status: "Completed",
          $or: [
            { processedAt: { $gte: since } },
            { processedAt: { $exists: false }, createdAt: { $gte: since } },
          ],
        },
        { session },
      )
      .toArray();
    const count = history.length,
      volume = history.reduce((n, t) => n + t.amountMinor, 0);
    const input = {
      amountMinor: transaction.amountMinor,
      currency: transaction.currency,
      sourceAccountStatus: source.status,
      destinationAccountStatus: destination.status,
      sourceBalanceMinor: source.balanceMinor,
      completedOutgoingCount24h: count,
      completedOutgoingVolumeMinor24h: volume,
      sourceClientStatus: sourceClient?.status ?? "Unknown",
      destinationClientStatus: destinationClient?.status ?? "Unknown",
    };
    const scored = evaluateRiskPolicy({ transaction, input, policy });
    return {
      assessmentId: randomUUID(),
      transactionId: transaction.transactionId,
      policyId: policy.policyId,
      policyVersion: policy.version,
      riskScore: scored.riskScore,
      riskLevel: scored.riskLevel,
      approvalRequired: scored.approvalRequired,
      triggeredRules: scored.triggeredRules,
      evaluatedInputs: input,
      rawScore: scored.rawScore,
      scoreCapped: scored.scoreCapped,
      assessedAt: iso(),
      createdAt: iso(),
    };
  }
  return { evaluateRisk };
}
