import test from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  verifyPassword,
  digest,
  secret,
} from "../src/security/crypto.js";
import { rolePermissions, allowedStage } from "../src/security/policy.js";
test("password hashes are salted and verified without plaintext", async () => {
  const p = "Assignment4-test-password!",
    a = await hashPassword(p),
    b = await hashPassword(p);
  assert.notEqual(a, b);
  assert.ok(!a.includes(p));
  assert.ok(await verifyPassword(p, a));
  assert.equal(await verifyPassword("wrong", a), false);
  await assert.rejects(hashPassword("short"));
});
test("eight system roles and no administrator or manager approval privilege", () => {
  assert.equal(Object.keys(rolePermissions).length, 8);
  for (const role of ["Manager", "System Administrator", "Auditor", "Customer"])
    for (const level of ["Medium", "High", "Critical"])
      for (const stage of [1, 2])
        assert.equal(allowedStage([role], level, stage), false);
});
test("mandatory approval role and stage restrictions", () => {
  assert.ok(allowedStage(["Operations Reviewer"], "Medium", 1));
  assert.ok(allowedStage(["Operations Reviewer"], "High", 1));
  assert.ok(!allowedStage(["Operations Reviewer"], "High", 2));
  assert.ok(allowedStage(["Senior Reviewer"], "High", 2));
  assert.ok(allowedStage(["Senior Reviewer"], "Critical", 1));
  assert.ok(allowedStage(["Compliance Reviewer"], "Critical", 2));
});
test("refresh credential digest is deterministic and secrets are random", () => {
  const a = secret(),
    b = secret();
  assert.notEqual(a, b);
  assert.equal(digest(a), digest(a));
  assert.notEqual(digest(a), digest(b));
  assert.equal(digest(a).length, 64);
});
test("mandatory medium stage and custom roles cannot grant approval authority", async () => {
  const { editablePermission } = await import("../src/security/policy.js");
  assert.equal(allowedStage(["Operations Reviewer"], "Medium", 2), false);
  assert.equal(editablePermission("approvals.high.stage2"), false);
  assert.equal(editablePermission("roles.update"), false);
  assert.equal(editablePermission("transactions.own.create"), false);
  assert.equal(editablePermission("transactions.read"), true);
});
