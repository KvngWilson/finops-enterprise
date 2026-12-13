import test from "node:test";
import assert from "node:assert/strict";
import { createAuthorization } from "../src/security/authorization.js";
import { editablePermission, rolePermissions } from "../src/security/policy.js";

const registry = { userId: "user", provider: "local", createdAt: new Date(), authVersion: "v1" };
async function authorize(role, path, method, permissions = rolePermissions[role], csrf = true) {
  const user = { userId: "user", roles: [role], customerId: role === "Customer" ? "client" : undefined, authVersion: "v1" };
  const auth = createAuthorization({
    sessions: { findOne: async () => registry, updateOne: async () => {} },
    accounts: { find: () => ({ toArray: async () => [] }) },
    active: async () => user, permissions: async () => permissions,
    event: async () => {}, now: () => new Date(), date: ms => new Date(Date.now() + ms),
  });
  const req = { method, path, get: key => key === "x-csrf-token" && csrf ? "csrf" : undefined, sessionID: "session", session: { userId: "user", csrf: "csrf" } };
  let passed = false;
  await auth.protectBusiness(req, {}, () => { passed = true; });
  return passed;
}
test("new business endpoints enforce explicit roles, customer isolation and CSRF", async () => {
  const paths = [["/accounts/a", "PATCH"], ["/transactions/a/documents", "GET"], ["/transactions/a/documents", "POST"], ["/risk/preview", "POST"], ["/risk/analytics", "GET"], ["/risk/alerts/a/acknowledge", "POST"], ["/approvals/policies", "POST"], ["/approvals/policies/a/activate", "POST"]];
  for (const [path, method] of paths) {
    assert.equal(await authorize("System Administrator", path, method), true);
    await assert.rejects(authorize("Customer", path, method, rolePermissions["System Administrator"]), {status:403});
    if (method === "POST" || method === "PATCH") await assert.rejects(authorize("System Administrator", path, method, undefined, false), {status:403});
  }
  await assert.rejects(authorize("Auditor", "/transactions/a/documents", "POST"), {status:403});
  await assert.rejects(authorize("Manager", "/approvals/policies", "POST"), {status:403});
  await assert.rejects(authorize("Manager", "/risk/alerts/a/acknowledge", "POST"), {status:403});
  for (const permission of ["users.mfa-policy", "approvals.policies.manage", "risk.alerts.acknowledge", "documents.create", "accounts.update"]) assert.equal(editablePermission(permission), false);
});
