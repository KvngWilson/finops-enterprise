const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const net = require("node:net");

test("simulator validates accounts, deduplicates transactions and persists status across restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finops-sim-"));
  const socket = net.createServer();
  await new Promise((r) => socket.listen(0, "127.0.0.1", r));
  const port = socket.address().port;
  await new Promise((r) => socket.close(r));
  const base = `http://127.0.0.1:${port}`;
  let child;
  const start = async () => {
    child = spawn(process.execPath, [join(__dirname, "server.js")], {
      env: {
        ...process.env,
        PORT: String(port),
        STATE_FILE: join(dir, "state.json"),
        EXTERNAL_API_KEY: "fixture-key",
      },
      stdio: "ignore",
    });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(base + "/api/health")).ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 30));
    }
    throw Error("Simulator did not start");
  };
  const stop = async () => {
    if (child && child.exitCode === null) {
      const done = new Promise((r) => child.once("exit", r));
      child.kill();
      await done;
    }
  };
  try {
    await start();
    const headers = {
      Authorization: "Bearer fixture-key",
      "Content-Type": "application/json",
    };
    const transactionId = randomUUID(),
      sourceAccountId = randomUUID(),
      destinationAccountId = randomUUID();
    const verify = (accountId, requestHeaders = headers) =>
      fetch(base + "/api/accounts/verify", {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify({ accountId }),
      });
    assert.equal((await verify(sourceAccountId, {})).status, 401);
    assert.equal((await verify("bad")).status, 400);
    assert.equal((await (await verify(sourceAccountId)).json()).verified, true);
    const body = {
      transactionId,
      sourceAccountId,
      destinationAccountId,
      amountMinor: 500,
      currency: "CAD",
    };
    const submit = (b = body) =>
      fetch(base + "/api/transactions", {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": transactionId },
        body: JSON.stringify(b),
      });
    const first = await submit();
    assert.equal(first.status, 201);
    const result = await first.json();
    const again = await submit();
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), result);
    assert.equal((await submit({ ...body, amountMinor: 501 })).status, 409);
    await stop();
    await start();
    assert.deepEqual(
      await (
        await fetch(base + "/api/transactions/" + transactionId, { headers })
      ).json(),
      result,
    );
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
