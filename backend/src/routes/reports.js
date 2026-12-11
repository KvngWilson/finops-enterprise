import { report, reportTypes } from "../services/reporting.js";
import { csv, pdf, reportFilename } from "../services/report-export.js";
import { fail } from "../domain.js";
export function mountReports(r) {
  r.get("/reports/overview", async (req, res) => {
    const types = reportTypes.filter(
      (t) =>
        req.permissions.includes("reports." + t) &&
        (!req.customerId || ["financial", "transactions"].includes(t)),
    );
    const entries = await Promise.all(
      types.map(async (t) => [t, (await report(t, {}, req)).summary]),
    );
    res.json({ data: Object.fromEntries(entries) });
  });
  r.get("/reports/:type/export", async (req, res) => {
    const format = req.query.format;
    if (!["csv", "pdf"].includes(format))
      fail(400, "VALIDATION", "Invalid export format");
    const { format: _, ...filters } = req.query;
    const data = await report(req.params.type, filters, req);
    res.set(
      "Content-Disposition",
      `attachment; filename="${reportFilename(data.type, format)}"`,
    );
    res
      .type(format === "csv" ? "text/csv" : "application/pdf")
      .send(format === "csv" ? csv(data) : pdf(data, filters));
  });
  r.get("/reports/:type", async (req, res) =>
    res.json({ data: await report(req.params.type, req.query, req) }),
  );
}
