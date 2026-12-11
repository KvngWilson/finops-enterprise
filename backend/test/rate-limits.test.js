import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createAuthLimiters } from "../src/security/rate-limits.js";

test("refresh and credential budgets are independent; credential routes share a limit", async () => {
  const app = express();
  const { credential, refresh } = createAuthLimiters();
  app.post("/refresh", refresh, (_req, res) => res.sendStatus(401));
  app.post("/session/login", credential, (_req, res) => res.sendStatus(401));
  app.post("/jwt/login", credential, (_req, res) => res.sendStatus(401));
  app.post("/mfa", credential, (_req, res) => res.sendStatus(401));
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = async (path, status, code) => {
      const response = await fetch(base + path, { method: "POST" });
      assert.equal(response.status, status, path);
      if (code) {
        assert.equal((await response.json()).error.code, code);
        assert.ok(Number(response.headers.get("retry-after")) > 0);
      } else await response.text();
    };
    for (let i = 0; i < 15; i++) await post("/refresh", 401);
    await post("/refresh", 429, "REFRESH_RATE_LIMIT");
    for (let i = 0; i < 15; i++) {
      await post(i % 2 ? "/session/login" : "/jwt/login", 401);
    }
    await post("/mfa", 429, "AUTH_RATE_LIMIT");
    await post("/jwt/login", 429, "AUTH_RATE_LIMIT");
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
