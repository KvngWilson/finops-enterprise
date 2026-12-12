"use client";
import { useEffect, useState } from "react";
import { Pager, Status, human as humanLabel } from "./ui";
import { CashFlowChart } from "./CashFlowChart";
import { ReportChart } from "./charts";
import { secureFetch, requestJson, type Identity } from "./auth/client";
type Data = Record<string, any>;
export const reports = [
  "financial",
  "transactions",
  "clients",
  "risk",
  "approvals",
  "integrations",
] as const;
export const reportNames: Record<string, string> = {
  financial: "Financial Report",
  transactions: "Transaction Report",
  clients: "Client Report",
  risk: "Risk Report",
  approvals: "Approval Report",
  integrations: "Integration Report",
};
const reportFilters: Record<string, string[]> = {
  financial: [
    "from",
    "to",
    "currency",
    "accountType",
    "clientId",
    "transactionType",
    "status",
  ],
  transactions: [
    "from",
    "to",
    "currency",
    "accountType",
    "clientId",
    "transactionType",
    "status",
  ],
  clients: ["from", "to", "accountType", "clientId", "status"],
  risk: [
    "from",
    "to",
    "riskLevel",
    "clientId",
    "currency",
    "accountType",
    "transactionType",
    "status",
  ],
  approvals: [
    "from",
    "to",
    "riskLevel",
    "clientId",
    "currency",
    "accountType",
    "transactionType",
    "status",
  ],
  integrations: ["from", "to", "status", "operation"],
  history: ["from", "to", "status", "operation", "search"],
};
const operations = [
  "TestConnection",
  "VerifyAccount",
  "SubmitTransaction",
  "VerifyStatus",
];
const choices: Record<string, string[]> = {
  currency: ["CAD", "USD"],
  accountType: ["Operating", "Savings", "Investment"],
  transactionType: ["Transfer"],
  riskLevel: ["Low", "Medium", "High", "Critical"],
  operation: operations,
};
const statuses: Record<string, string[]> = {
  clients: ["Active", "Inactive", "Suspended"],
  approvals: [
    "Pending",
    "InReview",
    "Escalated",
    "Approved",
    "Rejected",
    "Cancelled",
  ],
  integrations: ["Success", "Failed"],
  history: ["Success", "Failed"],
};
const human = (k: string) => humanLabel(k).replace(/ Minor$/, " (minor units)");
const show = (v: any) =>
  v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v);
const get = (
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
) =>
  requestJson("/api/" + path, {
    method,
    signal,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
function Metrics({ data }: { data: Data }) {
  return (
    <div className="cards analytics-metrics">
      {Object.entries(data || {}).flatMap(([k, v]) =>
        v !== null && typeof v === "object"
          ? Object.entries(v).map(([key, val]) => (
              <article key={k + key}>
                <small>
                  {human(k)} · {key}
                </small>
                {typeof val === "object" && val !== null ? (
                  <dl>
                    {Object.entries(val).map(([n, x]) => (
                      <div key={n}>
                        <dt>{human(n)}</dt>
                        <dd>{show(x)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <strong>{show(val)}</strong>
                )}
              </article>
            ))
          : [
              <article key={k}>
                <small>{human(k)}</small>
                <strong>
                  {show(v)}
                  {k === "successRate" ? "%" : ""}
                </strong>
              </article>,
            ],
      )}
    </div>
  );
}
export const reportChartLabels: Record<string,{trend:string;distribution:string}> = {
  financial:{trend:"Monthly transaction volume (count)",distribution:"Transaction status"},
  transactions:{trend:"Monthly transaction activity",distribution:"Transaction status"},
  clients:{trend:"Monthly client registrations",distribution:"Account type distribution"},
  risk:{trend:"Monthly risk assessments",distribution:"Risk level distribution"},
  approvals:{trend:"Monthly approval workflows",distribution:"Workflow status"},
  integrations:{trend:"Monthly integration requests",distribution:"Request outcomes"},
};
function Distribution({ values, title = "Distribution" }: { values: Record<string, number>;title?:string }) {
  const colors = [
    "#16805d",
    "#185fbe",
    "#d5a843",
    "#b45353",
    "#7489a5",
    "#6d5495",
  ];
  const entries = Object.entries(values || {}),
    total = entries.reduce((a, [, v]) => a + v, 0);
  let position = 0;
  const slices = entries.map(([, v], i) => {
    const start = position;
    position += total ? (100 * v) / total : 0;
    return `${colors[i % colors.length]} ${start}% ${position}%`;
  });
  return (
    <section className="panel">
      <h2>{title}</h2>
      {total ? (
        <div className="analytics-pie-wrap">
          <div
            className="analytics-pie"
            role="img"
            aria-label={entries.map(([k, v]) => `${k}: ${v}`).join(", ")}
            style={{ background: `conic-gradient(${slices.join(",")})` }}
          />
          <div>
            {entries.map(([k, v], i) => (
              <p key={k}>
                <span style={{ color: colors[i % colors.length] }}>●</span> {k}:{" "}
                {v} ({Math.round((100 * v) / total)}%)
              </p>
            ))}
          </div>
        </div>
      ) : (
        <p>No matching data.</p>
      )}
    </section>
  );
}
function Table({
  rows,
  onOpen,
}: {
  rows: Data[];
  onOpen?: (id: string) => void;
}) {
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return (
    <section className="panel analytics-table">
      <h2>Records</h2>
      {!rows.length ? (
        <p>No matching records.</p>
      ) : (
        <div className="analytics-scroll">
          <table>
            <thead>
              <tr>
                {columns.map((k) => (
                  <th key={k}>{human(k)}</th>
                ))}
                {onOpen && <th>Details</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr
                  key={
                    row.integrationId ||
                    row.transactionId ||
                    row.clientId ||
                    row.assessmentId ||
                    row.workflowId ||
                    i
                  }
                >
                  {columns.map((k) => (
                    <td key={k}>
                      {[
                        "status",
                        "riskLevel",
                        "approvalStatus",
                        "externalStatus",
                      ].includes(k) ? (
                        <Status value={row[k]} />
                      ) : (
                        show(row[k])
                      )}
                    </td>
                  ))}
                  {onOpen && (
                    <td>
                      <button
                        className="secondary"
                        onClick={() => onOpen(row.integrationId)}
                      >
                        View
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
export function Filters({
  type,
  values,
  onChange,
  onApply,
  onClear,
  own = false,
}: {
  type: string;
  values: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
  onApply: () => void;
  onClear?: () => void;
  own?: boolean;
}) {
  return (
    <form
      className="panel filters analytics-filters"
      aria-label="Report filters"
      data-testid="report-filters"
      onSubmit={(e) => {
        e.preventDefault();
        onApply();
      }}
    >
      {(reportFilters[type] || [])
        .filter((k) => !own || k !== "clientId")
        .map((k) => {
          const options =
            k === "status"
              ? statuses[type] || ["Pending", "Completed", "Rejected"]
              : choices[k];
          return (
            <label key={k}>
              {human(k)}
              {options ? (
                <select
                  name={k}
                  aria-label={human(k)}
                  data-testid={`report-filter-${k}`}
                  value={values[k] || ""}
                  onChange={(e) => onChange({ ...values, [k]: e.target.value })}
                >
                  <option value="">All</option>
                  {options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  name={k}
                  aria-label={human(k)}
                  data-testid={`report-filter-${k}`}
                  type={["from", "to"].includes(k) ? "date" : "text"}
                  value={values[k] || ""}
                  onChange={(e) => onChange({ ...values, [k]: e.target.value })}
                />
              )}
            </label>
          );
        })}
      <button type="submit" data-testid="apply-filters">
        Apply filters
      </button>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          onChange({});
          onClear?.();
        }}
      >
        Clear filters
      </button>
    </form>
  );
}
export function ReportingIntegrationWorkspace({
  user,
  section,
  screen,
  onNavigate,
}: {
  user: Identity;
  section: "integration" | "report";
  screen: string;
  onNavigate: (screen: string) => void;
}) {
  const [data, setData] = useState<any>(null),
    [draft, setDraft] = useState<Record<string, string>>({}),
    [applied, setApplied] = useState<Record<string, string>>({}),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [config, setConfig] = useState<Data>({}),
    [verifyId, setVerifyId] = useState("");
  const report = section === "report",
    detail = screen.startsWith("detail/"),
    key = detail ? "history/" + screen.slice(7) : screen;
  const title = report
    ? screen === "overview"
      ? "Reporting Overview"
      : reportNames[screen]
    : detail
      ? "Integration Details"
      : (
          {
            overview: "Integration Overview",
            configuration: "Service Configuration",
            history: "Integration History",
          } as Record<string, string>
        )[screen];
  const query = new URLSearchParams(
    Object.entries(applied).filter(([, v]) => v),
  );
  if (!report && screen === "history") query.set("page", String(page));
  const queryString = query.toString();
  useEffect(() => {
    const ctl = new AbortController();
    setData(null);
    setError("");
    get(
      `${report ? "reports" : "integrations"}/${key}${queryString ? "?" + queryString : ""}`,
      "GET",
      undefined,
      ctl.signal,
    )
      .then((j) => {
        setData(j.data);
        if (j.pagination) setPages(Math.max(1, j.pagination.totalPages));
        if (!report && screen === "configuration") setConfig(j.data);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setError(e.message);
      });
    return () => ctl.abort();
  }, [report, key, queryString, revision, screen]);
  function go(next: string) {
    setDraft({});
    setApplied({});
    setPage(1);
    setNotice("");
    onNavigate(next);
  }
  async function action(path: string, method = "POST", body?: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const j = await get(path, method, body);
      setNotice(
        j.data.status
          ? `${j.data.status}${j.data.errorMessage ? ": " + j.data.errorMessage : ""}`
          : "Configuration saved",
      );
      if (path !== "integrations/test") setRevision((x) => x + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function download(format: string) {
    setError("");
    try {
      const params = new URLSearchParams(queryString);
      params.set("format", format);
      const r = await secureFetch(`/api/reports/${screen}/export?${params}`);
      if (!r.ok) throw Error("Export failed");
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      const filename = r.headers.get("Content-Disposition")
        ?.match(/filename="([a-z0-9.-]+)"/i)?.[1];
      a.download = filename || `finops-enterprise-${screen}-report.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const configBody = () =>
    Object.fromEntries(
      [
        "serviceName",
        "baseUrl",
        "timeout",
        "authenticationType",
        "enabled",
      ].map((k) => [k, config[k]]),
    );
  return (
    <div className="analytics-workspace">
      <header>
        <div>
          <small>
            {report ? "Reporting" : "Integration Management"} / {title}
          </small>
          <h1>{title}</h1>
        </div>
        <div className="actions">
          {report && screen !== "overview" && (
            <>
              <button onClick={() => void download("csv")}>Export CSV</button>
              <button onClick={() => void download("pdf")}>Export PDF</button>
            </>
          )}
          {detail && (
            <button className="secondary" onClick={() => go("history")}>
              Back to history
            </button>
          )}
          <button
            className="secondary"
            onClick={() => setRevision((x) => x + 1)}
          >
            Refresh
          </button>
        </div>
      </header>
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="notice">
          {notice}
        </div>
      )}
      {((report && screen !== "overview") ||
        (!report && screen === "history")) && (
        <Filters
          type={screen}
          values={draft}
          onChange={setDraft}
          onApply={() => {
            setApplied({ ...draft });
            setPage(1);
          }}
          onClear={() => {
            setApplied({});
            setPage(1);
          }}
          own={user.roles.includes("Customer")}
        />
      )}
      {!data && !error && <p>Loading…</p>}
      {data && report && screen === "overview" && (
        <>
          <div className="cards">
            {reports
              .filter((t) => user.permissions.includes("reports." + t))
              .map((t) => (
                <article key={t}>
                  <h2>{reportNames[t]}</h2>
                  <small>{data[t]?.total ?? 0} records</small>
                  <button onClick={() => go(t)}>Open report</button>
                </article>
              ))}
          </div>
          {Object.entries(data).map(([t, summary]) => (
            <section key={t}>
              <h2>{reportNames[t]}</h2>
              <Metrics data={summary as Data} />
            </section>
          ))}
        </>
      )}
      {data && report && screen !== "overview" && (
        <>
          <Metrics data={data.summary} />
          <div className="analytics-charts">
            <ReportChart title={reportChartLabels[screen]?.trend || "Monthly activity"} values={data.trend} />
            <Distribution title={reportChartLabels[screen]?.distribution} values={data.distribution} />
          </div>
          {screen === "financial" && Array.isArray(data.cashFlow) && <CashFlowChart rows={data.cashFlow}/>}
          <Table rows={data.rows} />
        </>
      )}
      {data && !report && screen === "overview" && (
        <>
          <Metrics
            data={Object.fromEntries(
              Object.entries(data).filter(
                ([k]) => !["recent", "trend"].includes(k),
              ),
            )}
          />
          <div className="analytics-charts">
            <ReportChart title="Integration activity" values={data.trend} />
            <Distribution
              values={{ Success: data.successful, Failed: data.failed }}
            />
          </div>
          {user.permissions.includes("integrations.verify") && (
            <section className="panel">
              <h2>Verification</h2>
              <label>
                Account or transaction ID
                <input
                  value={verifyId}
                  onChange={(e) => setVerifyId(e.target.value)}
                />
              </label>
              <div className="actions">
                <button
                  disabled={busy || !verifyId}
                  onClick={() =>
                    void action(
                      "integrations/verify-account/" +
                        encodeURIComponent(verifyId),
                    )
                  }
                >
                  Verify account
                </button>
                <button
                  disabled={busy || !verifyId}
                  onClick={() =>
                    void action(
                      "integrations/verify-status/" +
                        encodeURIComponent(verifyId),
                    )
                  }
                >
                  Verify transaction status
                </button>
              </div>
            </section>
          )}
          <Table rows={data.recent} onOpen={(id) => go("detail/" + id)} />
        </>
      )}
      {data && !report && screen === "configuration" && (
        <form
          className="panel form ui-entity-form"
          onSubmit={(e) => {
            e.preventDefault();
            void action("integrations/configuration", "PUT", configBody());
          }}
        >
          <h2>Connection settings</h2>
          {["serviceName", "baseUrl", "timeout"].map((k) => (
            <label key={k}>
              {human(k)}
              <input
                required
                type={k === "timeout" ? "number" : "text"}
                min={k === "timeout" ? 100 : undefined}
                max={k === "timeout" ? 30000 : undefined}
                value={config[k] ?? ""}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    [k]:
                      k === "timeout" ? Number(e.target.value) : e.target.value,
                  })
                }
              />
            </label>
          ))}
          <label>
            Authentication type
            <select
              value={config.authenticationType || "None"}
              onChange={(e) =>
                setConfig({ ...config, authenticationType: e.target.value })
              }
            >
              <option>None</option>
              <option>Bearer</option>
            </select>
          </label>
          <label>
            Service status
            <select
              value={String(config.enabled)}
              onChange={(e) =>
                setConfig({ ...config, enabled: e.target.value === "true" })
              }
            >
              <option value="true">Enabled</option>
              <option value="false">Disabled</option>
            </select>
          </label>
          <small>Credentials are managed in the server environment.</small>
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void action("integrations/test", "POST", configBody())
              }
            >
              Test Connection
            </button>
            <button disabled={busy} type="submit">
              Save Configuration
            </button>
          </div>
        </form>
      )}
      {data && !report && screen === "history" && (
        <>
          <Table rows={data} onOpen={(id) => go("detail/" + id)} />
          <Pager page={page} pages={pages} onChange={setPage} />
        </>
      )}
      {data && !report && detail && (
        <section className="panel">
          <h2>Request information</h2>
          <dl>
            {Object.entries(data).map(([k, v]) => (
              <div key={k}>
                <dt>{human(k)}</dt>
                <dd>{show(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
export function DashboardAnalytics({ user }: { user: Identity }) {
  const [data, setData] = useState<Data>({});
  useEffect(() => {
    if (!user.permissions.includes("reports.overview")) return;
    const ctl = new AbortController();
    get("reports/overview", "GET", undefined, ctl.signal)
      .then((j) => setData(j.data))
      .catch(() => {});
    return () => ctl.abort();
  }, [user]);
  return (
    <>
      {Object.entries(data).map(([k, v]) => (
        <section key={k}>
          <h2>{reportNames[k]}</h2>
          <Metrics data={v} />
        </section>
      ))}
    </>
  );
}
