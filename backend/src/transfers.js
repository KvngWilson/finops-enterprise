import { createHash } from "node:crypto";
import { dispatchExternal } from "./services/integration.js";
import { risk } from "./risk.js";
import { client, accounts, transactions } from "./db.js";
import {
  fields,
  id,
  money,
  str,
  choice,
  metadata,
  fail,
  transferRejection,
  clean,
} from "./domain.js";
export async function initiate(body, key, userId) {
  fields(body, [
    "sourceAccountId",
    "destinationAccountId",
    "amountMinor",
    "currency",
    "description",
  ]);
  key = str(key, "Idempotency-Key", 128);
  if (userId)
    key = createHash("sha256")
      .update(JSON.stringify([userId, key]))
      .digest("hex");
  const input = {
    sourceAccountId: id(body.sourceAccountId),
    destinationAccountId: id(body.destinationAccountId),
    amountMinor: money(body.amountMinor, true),
    currency: choice(body.currency, "currency", metadata.currencies),
    description: str(body.description, "description", 500),
  };
  if (input.sourceAccountId === input.destinationAccountId)
    fail(400, "VALIDATION", "Accounts must differ");
  return risk.initiateTransfer({ ...input, idempotencyKey: key });
}
export async function processTransfer(transactionId) {
  id(transactionId);
  const session = client.startSession();
  try {
    const processed = await session.withTransaction(
      async () => {
        const t = await transactions.findOne(
          { transactionId },
          { session, projection: clean },
        );
        if (!t) fail(404, "NOT_FOUND", "Transaction not found");
        if (t.status !== "Pending") return t;
        await risk.requireApproval(t, session);
        const a = await accounts.findOne(
          { accountId: t.sourceAccountId },
          { session },
        );
        const b = await accounts.findOne(
          { accountId: t.destinationAccountId },
          { session },
        );
        const rejectionReason = transferRejection(t, a, b);
        const result = {
          status: rejectionReason ? "Rejected" : "Completed",
          processedAt: new Date().toISOString(),
          rejectionReason,
          ...(!rejectionReason ? {externalStatus: "Pending"} : {}),
        };
        if (!rejectionReason) {
          const debit = await accounts.updateOne(
            {
              accountId: a.accountId,
              status: "Active",
              currency: t.currency,
              balanceMinor: { $gte: t.amountMinor },
            },
            { $inc: { balanceMinor: -t.amountMinor } },
            { session },
          );
          const credit = await accounts.updateOne(
            {
              accountId: b.accountId,
              status: "Active",
              currency: t.currency,
              balanceMinor: { $lte: Number.MAX_SAFE_INTEGER - t.amountMinor },
            },
            { $inc: { balanceMinor: t.amountMinor } },
            { session },
          );
          if (debit.modifiedCount !== 1 || credit.modifiedCount !== 1)
            fail(409, "CONCURRENT_CHANGE", "Account changed; retry processing");
        }
        const updated = await transactions.updateOne(
          { transactionId, status: "Pending" },
          { $set: result },
          { session },
        );
        if (updated.modifiedCount !== 1)
          fail(409, "CONCURRENT_CHANGE", "Transaction changed; retry");
        return { ...t, ...result };
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      },
    );
    return await dispatchExternal(processed);
  } finally {
    await session.endSession();
  }
}
