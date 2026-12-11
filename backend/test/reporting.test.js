import test from "node:test";
import assert from "node:assert/strict";
import { financialSummary } from "../src/services/financial-summary.js";
import { csv, pdf } from "../src/services/report-export.js";
import { rolePermissions } from "../src/security/policy.js";
test("financial calculations separate currencies, count only completed flows and respect selected accounts", () => {
  const tx = [
    {
      currency: "CAD",
      status: "Completed",
      sourceAccountId: "a",
      destinationAccountId: "b",
      amountMinor: 500,
    },
    {
      currency: "CAD",
      status: "Pending",
      sourceAccountId: "a",
      destinationAccountId: "b",
      amountMinor: 100,
    },
    {
      currency: "USD",
      status: "Completed",
      sourceAccountId: "c",
      destinationAccountId: "a",
      amountMinor: 80,
    },
  ];
  const result = financialSummary(
    tx,
    [{ currency: "CAD", balanceMinor: 1000 }],
    new Set(["a"]),
  );
  assert.deepEqual(result.CAD, {
    volume: 2,
    inflowsMinor: 0,
    outflowsMinor: 500,
    netCashFlowMinor: -500,
    accountBalancesMinor: 1000,
  });
  assert.equal(result.USD.inflowsMinor, 80);
  assert.equal(
    financialSummary(
      [],
      [
        { currency: "CAD", balanceMinor: Number.MAX_SAFE_INTEGER },
        { currency: "CAD", balanceMinor: 1 },
      ],
    ).CAD.accountBalancesMinor,
    "9007199254740992",
  );
});
test("CSV has headers, escapes quotes and spreadsheet formula injection; PDF has valid xref and pages", () => {
  const report = {
    type: "clients",
    summary: { total: 2 },
    rows: [{ companyName: '=HYPERLINK("x")' }, { companyName: "A,B" }],
  };
  const text = csv(report);
  assert.match(text, /clientId/);
  assert.ok(text.includes("'=HYPERLINK"));
  assert.ok(text.includes('"A,B"'));
  const doc = pdf(
    {
      ...report,
      rows: Array.from({ length: 80 }, () => ({ companyName: "A" })),
    },
    { from: "2026-01-01" },
  ).toString();
  assert.ok(doc.startsWith("%PDF-1.4"));
  assert.ok(doc.includes("2026-01-01"));
  assert.match(doc, /\/Count [2-9]/);
  const offset = Number(doc.match(/startxref\n(\d+)/)[1]);
  assert.equal(doc.slice(offset, offset + 4), "xref");
});
test("report and integration grants enforce least privilege", () => {
  assert.ok(rolePermissions.Customer.includes("reports.financial"));
  assert.ok(!rolePermissions.Customer.includes("reports.risk"));
  assert.ok(!rolePermissions.Auditor.includes("integrations.configure"));
  assert.ok(
    rolePermissions["System Administrator"].includes("integrations.configure"),
  );
  assert.ok(rolePermissions.Manager.includes("reports.integrations"));
});

test("branded exports preserve all six report schemas, empty data and precise currency amounts", async () => {
  const { reportColumns } = await import("../src/services/report-schema.js");
  const { reportFilename } = await import("../src/services/report-export.js");
  for (const [type, keys] of Object.entries(reportColumns)) {
    const row = Object.fromEntries(keys.map(k => [k, k === "currency" ? "CAD" : k === "amountMinor" ? "9007199254740993" : "fixture"]));
    const report = { type, summary: { byCurrency: { CAD: { inflowsMinor: "9007199254740993" } } }, rows: [row] };
    assert.equal(csv({ ...report, rows: [] }), keys.map(k => `"${k}"`).join(",") + "\r\n");
    assert.equal(reportFilename(type, "csv"), `finops-enterprise-${type}-report.csv`);
    assert.equal(reportFilename(type, "pdf"), `finops-enterprise-${type}-report.pdf`);
    const doc = pdf(report, { currency: "CAD" }).toString();
    assert.match(doc, /\/Author \(FinOps Enterprise\)/);
    assert.match(doc, /CAD 90,071,992,547,409\.93/);
    assert.match(doc, /Record 1 of 1/);
    assert.match(doc, /Page 1 of /);
    assert.match(pdf({ ...report, rows: [] }).toString(), /No matching records/);
  }
});

test("PDF handles long values, Unicode escapes, parentheses and byte-accurate page objects", () => {
  const doc = pdf({ type: "clients", summary: {}, rows: [{ companyName: "A (B) \\ Café 東京 " + "Z".repeat(12000) }] }).toString();
  assert.match(doc, /A \\\(B\\\)/);
  assert.match(doc, /\\\\u\{6771\}/);
  assert.match(doc, /Caf\\351/);
  const count = Number(doc.match(/\/Count (\d+)/)[1]);
  assert.ok(count > 1);
  assert.equal((doc.match(/\(FinOps Enterprise\) Tj/g) ?? []).length,count);
  assert.equal((doc.match(/\(Page \d+ of \d+\) Tj/g) ?? []).length,count);
  const xref = Number(doc.match(/startxref\n(\d+)/)[1]);
  const offsets = doc.slice(xref).split("\n").slice(3).filter(s=>/^\d{10} 00000 n /.test(s));
  offsets.forEach((s,i) => assert.ok(doc.slice(Number(s.slice(0,10))).startsWith(`${i+1} 0 obj\n`)));
});
