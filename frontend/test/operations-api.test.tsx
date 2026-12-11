import { afterEach, describe, expect, it, vi } from "vitest";
import { credentials, requestJson } from "../app/auth/client";
import { getRecord, listRecords, operationCommand, saveRecord, recordId } from "../app/operations/api";

afterEach(() => {
  vi.unstubAllGlobals();
  credentials.token = "";
  credentials.csrf = "";
});
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
describe("Typed operational API", () => {
  it("constructs explicit account and transfer payloads in minor units", () => {
    expect(operationCommand("accounts", "create", { clientId: "owner", currency: "CAD", accountType: "Operating", balanceMinor: "12.34", accountId: "ignored" })).toEqual({
      entity: "accounts", method: "POST", body: { clientId: "owner", currency: "CAD", accountType: "Operating", balanceMinor: 1234 },
    });
    expect(operationCommand("transactions", "create", { sourceAccountId: "a", destinationAccountId: "b", currency: "USD", amountMinor: "0.01", description: "Transfer", status: "Completed" }).body).toEqual({
      sourceAccountId: "a", destinationAccountId: "b", currency: "USD", amountMinor: 1, description: "Transfer",
    });
    expect(() => operationCommand("accounts", "create", { balanceMinor: "0.001" })).toThrow();
  });
  it("does not submit immutable registration numbers or nested account data during client updates", () => {
    const draft = { companyName: "Acme", registrationNumber: "IMMUTABLE", industry: "Technology", country: "Canada", contactEmail: "a@example.test", contactPhone: "123", status: "Active", accounts: [] };
    expect(operationCommand("clients", "edit", draft, "client-id")).toEqual({ entity: "clients", method: "PATCH", id: "client-id", body: { companyName: "Acme", industry: "Technology", country: "Canada", contactEmail: "a@example.test", contactPhone: "123", status: "Active" } });
    expect(recordId("accounts", { accountId: "account-id", clientId: "owner" })).toBe("account-id");
  });
  it("preserves query encoding, authorization and transfer idempotency headers", async () => {
    const fetcher = vi.fn(async (_path: string, _opts: RequestInit) => response({ data: [] }));
    vi.stubGlobal("fetch", fetcher);
    credentials.token = "jwt";
    credentials.csrf = "csrf";
    await listRecords("accounts", new URLSearchParams({ search: "A&B" }));
    await getRecord("transactions", "id/segment");
    await saveRecord(operationCommand("transactions", "create", { sourceAccountId: "a", destinationAccountId: "b", currency: "CAD", amountMinor: "1", description: "Test" }), "retry-key");
    expect(fetcher.mock.calls[0][0]).toBe("/api/v1/accounts?search=A%26B");
    expect(fetcher.mock.calls[1][0]).toBe("/api/v1/transactions/id%2Fsegment");
    const headers = new Headers(fetcher.mock.calls[2][1].headers);
    expect(headers.get("Idempotency-Key")).toBe("retry-key");
    expect(headers.get("Authorization")).toBe("Bearer jwt");
    expect(headers.get("X-CSRF-Token")).toBe("csrf");
    expect(JSON.parse(String(fetcher.mock.calls[2][1].body)).amountMinor).toBe(100);
  });
  it("exposes rate-limit information and handles non-JSON gateway errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "AUTH_RATE_LIMIT", message: "Try later" } }), { status: 429, headers: { "Retry-After": "30" } })));
    await expect(requestJson("/api/auth/session/login")).rejects.toMatchObject({ status: 429, code: "AUTH_RATE_LIMIT", retryAfter: "30", message: "Try later" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>gateway error</html>", { status: 502 })));
    await expect(requestJson("/api/v1/metadata")).rejects.toMatchObject({ status: 502, code: "REQUEST_FAILED" });
  });
});
