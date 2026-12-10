const printable = (v) =>
  v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
const csvCell = (v) => {
  let s = printable(v);
  if (/^[\s]*[=+@\-\t\r]/.test(s) && typeof v !== "number") s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
};
const columns = {
  financial: [
    "transactionId",
    "referenceNumber",
    "transactionType",
    "amountMinor",
    "currency",
    "status",
    "createdAt",
    "processedAt",
    "sourceAccountId",
    "destinationAccountId",
    "riskLevel",
    "approvalStatus",
    "externalStatus",
  ],
  transactions: [
    "transactionId",
    "referenceNumber",
    "transactionType",
    "amountMinor",
    "currency",
    "status",
    "createdAt",
    "processedAt",
    "sourceAccountId",
    "destinationAccountId",
    "riskLevel",
    "approvalStatus",
    "externalStatus",
  ],
  clients: [
    "clientId",
    "companyName",
    "industry",
    "status",
    "createdAt",
    "accounts",
    "transactions",
  ],
  risk: [
    "assessmentId",
    "transactionId",
    "riskLevel",
    "riskScore",
    "approvalRequired",
    "assessedAt",
    "alerts",
    "cases",
  ],
  approvals: [
    "workflowId",
    "transactionId",
    "status",
    "currentStage",
    "createdAt",
    "updatedAt",
    "riskLevel",
    "processingTimeMs",
  ],
  integrations: [
    "integrationId",
    "operation",
    "transactionId",
    "externalReference",
    "status",
    "responseTime",
    "httpStatus",
    "createdAt",
  ],
};
export function csv(report) {
  const keys = columns[report.type];
  return (
    [
      keys.map(csvCell).join(","),
      ...report.rows.map((r) => keys.map((k) => csvCell(r[k])).join(",")),
    ].join("\r\n") + "\r\n"
  );
}
// Dependency-free PDF with paginated, wrapped text records and byte-accurate xref.
export function pdf(report, filters = {}) {
  const escape = (s) =>
    s.replace(/[^\x20-\x7e]/g, "?").replace(/[\\()]/g, "\\$&");
  const lines = [
    `FinOps Enterprise - ${report.type} report`,
    `Period: ${filters.from || "All dates"} to ${filters.to || "Present"}`,
    `Filters: ${JSON.stringify(filters)}`,
    `Summary: ${JSON.stringify(report.summary)}`,
    "Records (monetary amounts in minor units):",
    ...report.rows.map((r) =>
      columns[report.type].map((k) => `${k}: ${printable(r[k])}`).join(" | "),
    ),
  ].flatMap((s) => s.match(/.{1,100}/g) || [""]);
  const pages = [];
  for (let i = 0; i < lines.length; i += 48) pages.push(lines.slice(i, i + 48));
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
  ];
  const kids = [];
  for (const page of pages) {
    const n = objs.length + 1;
    kids.push(`${n} 0 R`);
    const stream =
      "BT /F1 8 Tf 36 800 Td 15 TL " +
      page
        .map((l, i) => (i ? "T* " : "") + "(" + escape(l) + ") Tj")
        .join("\n") +
      " ET";
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${n + 1} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    );
  }
  objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(" ")}] >>`;
  let out = "%PDF-1.4\n",
    offsets = [0];
  for (const [i, o] of objs.entries()) {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out);
  out +=
    `xref\n0 ${offsets.length}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}
