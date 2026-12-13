import mongoose from "mongoose";
const { MongoClient } = mongoose.mongo;
export const client = new MongoClient(
  process.env.MONGODB_URI || "mongodb://localhost:27017/?replicaSet=rs0",
);
export const db = client.db(process.env.MONGODB_DATABASE || "finops");
export const clients = db.collection("clients"),
  accounts = db.collection("accounts"),
  transactions = db.collection("transactions");
export async function connect() {
  await client.connect();
  for (const [name, field] of [
    ["integrationConfigurations", "updatedBy"],
    ["integrationLogs", "transactionId"],
  ]) {
    const invalid = await db.collection(name).findOne(
      { $expr: { $not: [{ $in: [{ $type: "$" + field }, ["objectId", "null", "missing"]] }] } },
      { projection: { _id: 1 } },
    );
    if (invalid) throw Error("Invalid " + name + "." + field + ". Select a fresh development database.");
  }
  for (const [c, keys] of [
    [clients, ["clientId", "registrationNumber"]],
    [accounts, ["accountId", "accountNumber"]],
    [transactions, ["transactionId", "referenceNumber"]],
  ])
    for (const key of keys) await c.createIndex({ [key]: 1 }, { unique: true });
  await transactions.createIndex(
    { idempotencyKey: 1 },
    {
      unique: true,
      partialFilterExpression: { idempotencyKey: { $type: "string" } },
    },
  );
  await transactions.createIndex({ createdAt: -1, transactionId: -1 });
  await accounts.createIndex({ clientId: 1 });
  await db
    .collection("transaction_documents")
    .createIndex({ transactionId: 1, slot: 1 }, { unique: true });
  await db
    .collection("integrationLogs")
    .createIndex({ integrationId: 1 }, { unique: true });
  await db.collection("integrationLogs").createIndex({ createdAt: -1 });
}
