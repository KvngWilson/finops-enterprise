const express = require("express");
const fs = require("node:fs");
const crypto = require("node:crypto");
const file = process.env.STATE_FILE || "/data/transactions.json";
let state = {};
try {
  state = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const validId = (v) => typeof v === "string" && uuid.test(v);
function persist(next) {
  fs.writeFileSync(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
  state = next;
}
const app = express();
app.disable("x-powered-by");
app.get("/api/health", (_req, res) => res.json({ status: "available" }));
app.use("/api", (req, res, next) => {
  if (
    process.env.EXTERNAL_API_KEY &&
    req.get("authorization") !== "Bearer " + process.env.EXTERNAL_API_KEY
  )
    return res.status(401).json({ error: "Unauthorized" });
  next();
});
app.use("/api", express.json({ limit: "16kb" }));
function verify(req, res) {
  const accountId = req.body?.accountId;
  if (typeof accountId !== "string" || !validId(accountId))
    return res.status(400).json({ error: "Invalid account" });
  res.json({ accountId, verified: true });
}
app.post("/api/accounts/verify", verify);
app.get("/api/transactions/:id", (req, res) => {
  const key = req.params.id;
  if (!validId(key) || !state[key])
    return res.status(404).json({ error: "Not found" });
  res.json(state[key].result);
});
app.post("/api/transactions", (req, res) => {
  const b = req.body;
  const send = (status, data) => res.status(status).json(data);
  if (
    !b ||
    !["transactionId", "sourceAccountId", "destinationAccountId"].every(
      (k) => typeof b[k] === "string",
    ) ||
    !validId(b.transactionId) ||
    !validId(b.sourceAccountId) ||
    !validId(b.destinationAccountId) ||
    b.sourceAccountId === b.destinationAccountId ||
    !Number.isSafeInteger(b.amountMinor) ||
    b.amountMinor <= 0 ||
    !["CAD", "USD"].includes(b.currency) ||
    req.headers["idempotency-key"] !== b.transactionId
  )
    return send(400, { error: "Invalid transaction" });
  const key = b.transactionId,
    hash = crypto
      .createHash("sha256")
      .update(
        JSON.stringify([
          b.sourceAccountId,
          b.destinationAccountId,
          b.amountMinor,
          b.currency,
        ]),
      )
      .digest("hex");
  if (state[key])
    return state[key].hash === hash
      ? send(200, state[key].result)
      : send(409, { error: "Conflicting transaction" });
  const result = {
    transactionId: key,
    externalReference: crypto.randomUUID(),
    status: "Completed",
  };
  persist({ ...state, [key]: { hash, result } });
  return send(201, result);
});
app.get("/api/exchange-rates", (req, res) => {
  const base = req.query.base ?? "CAD";
  if (base !== "CAD" && base !== "USD")
    return res.status(400).json({ error: "Unsupported base" });
  const rates = base === "CAD" ? { CAD: 1, USD: 0.8 } : { USD: 1, CAD: 1.25 };
  res.json({ base, rates, simulated: true });
});
app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((error, _req, res, _next) => {
  const status = error.status === 413 ? 413 : error.status === 400 ? 400 : 500;
  res
    .status(status)
    .json({ error: status === 500 ? "Service failure" : "Invalid request" });
});
module.exports = app;
if (require.main === module)
  app.listen(Number(process.env.PORT || 4000), "0.0.0.0");
