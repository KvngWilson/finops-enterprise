import { readFile } from "node:fs/promises";
import { connect, client, db, clients, accounts, transactions } from "./db.js";
import { id, money, choice, metadata } from "./domain.js";
await connect();
try {
  const marker = db.collection("migrations");
  if (
    await marker.findOne({
      _id: { $in: ["initial-ledger-v1", "assignment-1"] },
    })
  ) {
    console.log("Already migrated");
  } else {
    const data = await Promise.all(
      ["clients", "accounts", "transactions"].map(async (name) =>
        JSON.parse(
          await readFile(
            new URL(`../data/${name}.json`, import.meta.url),
            "utf8",
          ),
        ),
      ),
    );
    if (data.some((a) => !Array.isArray(a) || !a.length))
      throw Error("Invalid or empty dataset");
    const [cs, as, ts] = data;
    const cm = new Map(cs.map((c) => [id(c.clientId), c]));
    const am = new Map(as.map((a) => [id(a.accountId), a]));
    for (const a of as) {
      if (!cm.has(a.clientId)) throw Error("Missing owner");
      money(a.balanceMinor);
      choice(a.currency, "currency", metadata.currencies);
    }
    for (const t of ts) {
      id(t.transactionId);
      money(t.amountMinor, true);
      if (
        t.sourceAccountId === t.destinationAccountId ||
        am.get(t.sourceAccountId)?.currency !== t.currency ||
        am.get(t.destinationAccountId)?.currency !== t.currency
      )
        throw Error("Invalid transfer relationship");
      choice(t.status, "status", metadata.transactionStatuses);
    }
    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        if (
          await marker.findOne(
            { _id: { $in: ["initial-ledger-v1", "assignment-1"] } },
            { session },
          )
        )
          return;
        for (const [collection, rows, key] of [
          [clients, cs, "clientId"],
          [accounts, as, "accountId"],
          [transactions, ts, "transactionId"],
        ])
          await collection.bulkWrite(
            rows.map((row) => ({
              updateOne: {
                filter: { [key]: row[key] },
                update: { $setOnInsert: row },
                upsert: true,
              },
            })),
            { session },
          );
        await marker.insertOne(
          {
            _id: "initial-ledger-v1",
            completedAt: new Date(),
            counts: data.map((a) => a.length),
          },
          { session },
        );
      });
    } finally {
      await session.endSession();
    }
    console.log(
      "Migration complete",
      data.map((a) => a.length),
    );
  }
} finally {
  await client.close();
}
