const http = require("node:http");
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
const server = http.createServer(async (req, res) => {
  const send = (status, data) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (req.method === "GET" && path === "/health")
      return send(200, { status: "available" });
    if (
      process.env.EXTERNAL_API_KEY &&
      req.headers.authorization !== `Bearer ${process.env.EXTERNAL_API_KEY}`
    )
      return send(401, { error: "Unauthorized" });
    if (req.method === "GET" && path.startsWith("/accounts/")) {
      const accountId = path.split("/")[2];
      return validId(accountId)
        ? send(200, { accountId, verified: true })
        : send(400, { error: "Invalid account" });
    }
    if (req.method === "GET" && path.startsWith("/transactions/")) {
      const key = path.split("/")[2];
      return validId(key) && state[key]
        ? send(200, state[key].result)
        : send(404, { error: "Not found" });
    }
    if (req.method === "POST" && path === "/transactions") {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 16384)
          return send(413, { error: "Request too large" });
      }
      let b;
      try {
        b = JSON.parse(raw);
      } catch {
        return send(400, { error: "Invalid JSON" });
      }
      if (
        !b ||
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
    }
    return send(404, { error: "Not found" });
  } catch {
    return send(500, { error: "Service failure" });
  }
});
server.listen(Number(process.env.PORT || 4000), "0.0.0.0");
