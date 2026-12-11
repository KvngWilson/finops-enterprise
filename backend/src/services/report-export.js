import { reportColumns } from "./report-schema.js";
const printable = (v) =>
  v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
const csvCell = (v) => {
  let s = printable(v);
  if (/^[\s]*[=+@\-\t\r]/.test(s) && typeof v !== "number") s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
};
export function csv(report) {
  const keys = reportColumns[report.type];
  return (
    [
      keys.map(csvCell).join(","),
      ...report.rows.map((r) => keys.map((k) => csvCell(r[k])).join(",")),
    ].join("\r\n") + "\r\n"
  );
}
export const reportFilename = (type, format) => `finops-enterprise-${type}-report.${format}`;

export { renderReportPdf as pdf } from "./report-pdf.js";
