"use client";
import { useEffect, useRef, useState } from "react";
import RiskWorkspace from "./risk";
import {
  Assignment5Workspace,
  DashboardAnalytics,
  reports,
  reportNames,
} from "./assignment5";
import SecurityWorkspace, {
  AuthGate,
  secureFetch,
  type Identity,
} from "./security";
import type { FormEvent } from "react";
type RecordData = Record<string, any>;
type Entity = "clients" | "accounts" | "transactions";
type Section = Entity | "dashboard";
const api = "/api/v1";
async function request(path: string, options: RequestInit = {}) {
  const r = await secureFetch(api + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
    cache: "no-store",
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error?.message || "Request failed");
  return j;
}
function cents(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw Error("Enter a nonnegative amount with at most two decimal places");
  const [w, f = ""] = s.split(".");
  const n = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("Amount too large");
  return Number(n);
}
function cash(n: number, c: string) {
  const v = BigInt(n);
  return `${c} ${(v / 100n).toLocaleString("en-CA")}.${(v % 100n).toString().padStart(2, "0")}`;
}
const labels: Record<string, string> = {
  companyName: "Company",
  registrationNumber: "Registration",
  industry: "Industry",
  country: "Country",
  contactEmail: "Email",
  contactPhone: "Phone",
  accountType: "Account type",
  clientId: "Client ID",
  currency: "Currency",
  balanceMinor: "Balance",
  sourceAccountId: "Source account",
  destinationAccountId: "Destination account",
  amountMinor: "Amount",
  description: "Description",
  referenceNumber: "Reference",
  accountNumber: "Account",
  status: "Status",
  createdAt: "Created",
  processedAt: "Processed",
  rejectionReason: "Rejection reason",
};
const columns: Record<Entity, string[]> = {
  clients: ["companyName", "registrationNumber", "industry", "status"],
  accounts: ["accountNumber", "accountType", "balanceMinor", "status"],
  transactions: [
    "referenceNumber",
    "amountMinor",
    "status",
    "riskLevel",
    "approvalStatus",
    "createdAt",
  ],
};
const keys: Record<Entity, string> = {
  clients: "clientId",
  accounts: "accountId",
  transactions: "transactionId",
};
export default function Home() {
  return (
    <AuthGate>
      {(user, logout) => <Portal user={user} logout={logout} />}
    </AuthGate>
  );
}
function Portal({
  user,
  logout,
}: {
  user: Identity;
  logout: () => Promise<void>;
}) {
  const [securityOpen, setSecurityOpen] = useState(false);
  const [a5, setA5] = useState<"integration" | "report" | null>(null);
  const [a5Screen, setA5Screen] = useState("overview");
  function navigateA5(section: "integration" | "report", screen: string) {
    setA5(section);
    setA5Screen(screen);
    setSecurityOpen(false);
    setRiskOpen(false);
  }
  const own = user.roles.includes("Customer"),
    can = (p: string) => user.permissions.includes(p);
  const [riskOpen, setRiskOpen] = useState(false);
  const [section, setSection] = useState<Section>(
      can("dashboard.read")
        ? "dashboard"
        : can(own ? "accounts.own.read" : "accounts.read")
          ? "accounts"
          : can("clients.read")
            ? "clients"
            : "transactions",
    ),
    [rows, setRows] = useState<RecordData[]>([]),
    [summary, setSummary] = useState<RecordData>({}),
    [detail, setDetail] = useState<RecordData | null>(null),
    [mode, setMode] = useState<"list" | "detail" | "create" | "edit">("list"),
    [form, setForm] = useState<RecordData>({}),
    [meta, setMeta] = useState<RecordData>({}),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [industry, setIndustry] = useState(""),
    [accountType, setAccountType] = useState(""),
    [currency, setCurrency] = useState(""),
    [accountFilter, setAccountFilter] = useState(""),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [refresh, setRefresh] = useState(0);
  const lock = useRef(false),
    idem = useRef(""),
    payload = useRef("");
  const entity = section === "dashboard" ? "transactions" : section;
  useEffect(() => {
    request("/metadata")
      .then((j) => setMeta(j.data))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (mode !== "list") return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), pageSize: "10" });
    if (search && section !== "accounts") params.set("search", search);
    if (status) params.set("status", status);
    if (section === "transactions") {
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (accountFilter) params.set("accountId", accountFilter);
    }
    if (section === "clients" && industry) params.set("industry", industry);
    if (section === "accounts") {
      if (accountType) params.set("accountType", accountType);
      if (currency) params.set("currency", currency);
      if (accountFilter) params.set("clientId", accountFilter);
    }
    request(
      section === "dashboard" ? "/dashboard/summary" : `/${section}?${params}`,
      { signal: controller.signal },
    )
      .then((j) => {
        if (section === "dashboard") setSummary(j.data);
        else {
          setRows(j.data);
          setPages(j.pagination.totalPages);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [
    section,
    mode,
    search,
    status,
    from,
    to,
    industry,
    accountType,
    currency,
    accountFilter,
    page,
    refresh,
  ]);
  function navigate(s: Section, filter = "") {
    setA5(null);
    setSecurityOpen(false);
    setRiskOpen(false);
    setSection(s);
    setMode("list");
    setDetail(null);
    setSearch("");
    setStatus("");
    setFrom("");
    setTo("");
    setIndustry("");
    setAccountType("");
    setCurrency("");
    setAccountFilter(filter);
    setPage(1);
    setError("");
    setNotice("");
  }
  async function open(e: Entity, id: string) {
    setBusy(true);
    setError("");
    try {
      const j = await request(`/${e}/${id}`);
      setSection(e);
      setDetail(j.data);
      setMode("detail");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function create() {
    setForm({
      currency: "CAD",
      accountType: "Operating",
      industry: meta.industries?.[0],
      country: "Canada",
      balanceMinor: "0",
    });
    idem.current = "";
    payload.current = "";
    setError("");
    setMode("create");
  }
  function edit() {
    if (!detail) return;
    setForm({ ...detail });
    setMode("edit");
  }
  const formKeys =
    entity === "clients"
      ? [
          "companyName",
          ...(mode === "edit" ? [] : ["registrationNumber"]),
          "industry",
          "country",
          "contactEmail",
          "contactPhone",
          ...(mode === "edit" ? ["status"] : []),
        ]
      : entity === "accounts"
        ? ["clientId", "accountType", "currency", "balanceMinor"]
        : [
            "sourceAccountId",
            "destinationAccountId",
            "currency",
            "amountMinor",
            "description",
          ];
  const options: Record<string, string[]> = {
    industry: meta.industries || [],
    country: meta.countries || [],
    accountType: meta.accountTypes || [],
    currency: meta.currencies || [],
    status: meta.clientStatuses || [],
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const body: RecordData = {};
      for (const k of formKeys)
        body[k] = k.endsWith("Minor") ? cents(String(form[k] ?? "")) : form[k];
      const json = JSON.stringify(body);
      const headers: Record<string, string> = {};
      if (entity === "transactions") {
        if (payload.current !== json) {
          idem.current = crypto.randomUUID();
          payload.current = json;
        }
        headers["Idempotency-Key"] = idem.current;
      }
      const j = await request(
        `/${entity}${mode === "edit" ? `/${detail?.[keys[entity]]}` : ""}`,
        { method: mode === "edit" ? "PATCH" : "POST", body: json, headers },
      );
      await open(entity, j.data[keys[entity]]);
      setNotice("Record saved");
    } catch (e: any) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function process() {
    if (lock.current || !detail) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const j = await request(`/transactions/${detail.transactionId}/process`, {
        method: "POST",
      });
      await open("transactions", detail.transactionId);
      setNotice(`Transaction ${j.data.status.toLowerCase()}`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function value(row: RecordData, k: string) {
    const v = row[k];
    if (v === null || v === undefined) return "—";
    if (k.endsWith("Minor")) return cash(v, row.currency);
    if (k === "status")
      return <span className={"badge " + v.toLowerCase()}>{v}</span>;
    if (k.endsWith("At"))
      return String(v).replace("T", " ").slice(0, 19) + " UTC";
    return String(v);
  }
  function table(e: Entity, data: RecordData[]) {
    return (
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              {columns[e].map((k) => (
                <th key={k}>{labels[k] || k}</th>
              ))}
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r[keys[e]]}>
                {columns[e].map((k) => (
                  <td key={k}>{value(r, k)}</td>
                ))}
                <td>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => open(e, r[keys[e]])}
                  >
                    View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.length && <p className="empty">No records found.</p>}
      </div>
    );
  }
  return (
    <div className="shell">
      <aside>
        <div className="brand">
          FIN<span>OPS</span>
          <small>ENTERPRISE</small>
        </div>
        <p>Northbridge Commercial Bank</p>
        <nav>
          {(["dashboard", "clients", "accounts", "transactions"] as Section[])
            .filter((s) =>
              s === "dashboard"
                ? can("dashboard.read")
                : s === "clients"
                  ? can("clients.read")
                  : s === "accounts"
                    ? can(own ? "accounts.own.read" : "accounts.read")
                    : can(own ? "transactions.own.read" : "transactions.read"),
            )
            .map((s) => (
              <button
                key={s}
                className={section === s ? "active" : ""}
                onClick={() => navigate(s)}
              >
                {s[0].toUpperCase() + s.slice(1)}
              </button>
            ))}
          {!own && can("risk.assessments.read") && can("approvals.read") && (
            <button
              className={riskOpen ? "active" : ""}
              onClick={() => {
                setA5(null);
                setSecurityOpen(false);
                setRiskOpen(true);
              }}
            >
              Risk &amp; approvals
            </button>
          )}
          <button
            onClick={() => {
              setA5(null);
              setRiskOpen(false);
              setSecurityOpen(true);
            }}
          >
            Identity &amp; security
          </button>
          {can("integrations.read") && !own && (
            <>
              <button
                className={a5 === "integration" ? "active" : ""}
                onClick={() => navigateA5("integration", "overview")}
              >
                Integration Management
              </button>
              {a5 === "integration" && (
                <div className="a5-subnav">
                  <button onClick={() => navigateA5("integration", "overview")}>
                    Overview
                  </button>
                  {can("integrations.configure") && (
                    <button
                      onClick={() => navigateA5("integration", "configuration")}
                    >
                      Service Configuration
                    </button>
                  )}
                  <button onClick={() => navigateA5("integration", "history")}>
                    Integration History
                  </button>
                </div>
              )}
            </>
          )}
          {can("reports.overview") && (
            <>
              <button
                className={a5 === "report" ? "active" : ""}
                onClick={() => navigateA5("report", "overview")}
              >
                Reporting
              </button>
              {a5 === "report" && (
                <div className="a5-subnav">
                  <button onClick={() => navigateA5("report", "overview")}>
                    Overview
                  </button>
                  {reports
                    .filter((t) => can("reports." + t))
                    .map((t) => (
                      <button key={t} onClick={() => navigateA5("report", t)}>
                        {reportNames[t]}
                      </button>
                    ))}
                </div>
              )}
            </>
          )}
          <button onClick={() => void logout()}>Sign out</button>
        </nav>
        <div className="foot">Operations portal · Release 5</div>
      </aside>
      <main>
        {a5 ? (
          <Assignment5Workspace
            key={a5 + "/" + a5Screen}
            user={user}
            section={a5}
            screen={a5Screen}
            onNavigate={setA5Screen}
          />
        ) : securityOpen ? (
          <SecurityWorkspace user={user} />
        ) : riskOpen ? (
          <RiskWorkspace user={user} />
        ) : (
          <>
            <header>
              <div>
                <small>Corporate financial operations</small>
                <h1>
                  {section[0].toUpperCase() + section.slice(1)}
                  {mode !== "list" ? " / " + mode : ""}
                </h1>
              </div>
              {mode !== "list" ? (
                <button
                  className="secondary"
                  onClick={() => {
                    setMode("list");
                    setError("");
                    setNotice("");
                  }}
                >
                  Back to list
                </button>
              ) : section !== "dashboard" &&
                (section === "transactions"
                  ? own
                  : section === "clients"
                    ? can("clients.create")
                    : can("accounts.create")) ? (
                <button onClick={create}>
                  +{" "}
                  {section === "transactions"
                    ? "Initiate transfer"
                    : "Create " + section.slice(0, -1)}
                </button>
              ) : (
                <button
                  className="secondary"
                  onClick={() => setRefresh((x) => x + 1)}
                >
                  Refresh
                </button>
              )}
            </header>
            {error && (
              <div role="alert" className="error">
                {error}{" "}
                <button
                  className="secondary"
                  onClick={() => setRefresh((x) => x + 1)}
                >
                  Retry list
                </button>
              </div>
            )}
            {notice && (
              <div role="status" className="notice">
                {notice}
              </div>
            )}
            {loading && <p>Loading records…</p>}
            {mode === "list" &&
              !loading &&
              (section === "dashboard" ? (
                <>
                  <div className="cards">
                    {[
                      "totalClients",
                      "activeClients",
                      "totalAccounts",
                      "activeAccounts",
                      "totalTransactions",
                      "pendingTransactions",
                      "completedTransactions",
                      "rejectedTransactions",
                    ].map((k) => (
                      <article key={k}>
                        <small>{k.replace(/([A-Z])/g, " $1")}</small>
                        <strong>{summary[k] ?? "—"}</strong>
                      </article>
                    ))}
                  </div>
                  <DashboardAnalytics user={user} />
                  <h2>Recent transactions</h2>
                  {table("transactions", summary.recentTransactions || [])}
                </>
              ) : (
                <>
                  <div className="filters">
                    {section !== "accounts" && (
                      <input
                        aria-label="Search"
                        placeholder="Search records"
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setPage(1);
                        }}
                      />
                    )}
                    <select
                      aria-label="Status"
                      value={status}
                      onChange={(e) => {
                        setStatus(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">All statuses</option>
                      {(
                        meta[
                          section === "clients"
                            ? "clientStatuses"
                            : section === "accounts"
                              ? "accountStatuses"
                              : "transactionStatuses"
                        ] || []
                      ).map((s: string) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    {section === "clients" && (
                      <select
                        aria-label="Industry"
                        value={industry}
                        onChange={(e) => {
                          setIndustry(e.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="">All industries</option>
                        {options.industry.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    )}
                    {section === "accounts" && (
                      <>
                        <select
                          aria-label="Account type"
                          value={accountType}
                          onChange={(e) => {
                            setAccountType(e.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">All types</option>
                          {options.accountType.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                        <select
                          aria-label="Currency"
                          value={currency}
                          onChange={(e) => {
                            setCurrency(e.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">All currencies</option>
                          {options.currency.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </>
                    )}
                    {section === "transactions" && (
                      <>
                        <label>
                          From{" "}
                          <input
                            type="date"
                            value={from}
                            onChange={(e) => {
                              setFrom(e.target.value);
                              setPage(1);
                            }}
                          />
                        </label>
                        <label>
                          To{" "}
                          <input
                            type="date"
                            value={to}
                            onChange={(e) => {
                              setTo(e.target.value);
                              setPage(1);
                            }}
                          />
                        </label>
                      </>
                    )}
                    {accountFilter && (
                      <button
                        className="secondary"
                        onClick={() => setAccountFilter("")}
                      >
                        Clear related-record filter
                      </button>
                    )}
                  </div>
                  {table(entity, rows)}
                  <div className="pagination">
                    <button
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </button>
                    <span>
                      Page {page} of {Math.max(1, pages)}
                    </span>
                    <button
                      disabled={page >= pages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </>
              ))}
            {mode === "detail" && detail && (
              <section className="panel">
                <h2>
                  {detail.companyName ||
                    detail.accountNumber ||
                    detail.referenceNumber}
                </h2>
                <dl>
                  {Object.keys(detail)
                    .filter(
                      (k) =>
                        typeof detail[k] !== "object" || detail[k] === null,
                    )
                    .map((k) => (
                      <div key={k}>
                        <dt>{labels[k] || k}</dt>
                        <dd>{value(detail, k)}</dd>
                      </div>
                    ))}
                </dl>
                {entity === "clients" && (
                  <>
                    {can("clients.update") && (
                      <button onClick={edit}>Edit client</button>
                    )}
                    <h2>Associated accounts</h2>
                    {table("accounts", detail.accounts || [])}
                  </>
                )}
                {entity === "accounts" && (
                  <div className="actions">
                    {!own && (
                      <button onClick={() => open("clients", detail.clientId)}>
                        View owner
                      </button>
                    )}
                    <button
                      onClick={() => navigate("transactions", detail.accountId)}
                    >
                      View transaction history
                    </button>
                  </div>
                )}
                {entity === "transactions" && (
                  <div className="actions">
                    {(!own || detail.sourceAccount) && (
                      <button
                        className="secondary"
                        onClick={() => open("accounts", detail.sourceAccountId)}
                      >
                        Source account
                      </button>
                    )}
                    {(!own || detail.destinationAccount) && (
                      <button
                        className="secondary"
                        onClick={() =>
                          open("accounts", detail.destinationAccountId)
                        }
                      >
                        Destination account
                      </button>
                    )}
                    {can("transactions.process") &&
                      detail.status === "Pending" &&
                      ["Approved", "NotRequired"].includes(
                        detail.approvalStatus,
                      ) && (
                        <button disabled={busy} onClick={process}>
                          Process transfer
                        </button>
                      )}
                    {can("transactions.process") &&
                      detail.status === "Completed" &&
                      ["Pending", "Failed"].includes(detail.externalStatus) && (
                        <button disabled={busy} onClick={process}>
                          Retry external submission
                        </button>
                      )}
                    {can("integrations.verify") && detail.externalStatus && (
                      <button
                        disabled={busy}
                        className="secondary"
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const r = await secureFetch(
                              "/api/integrations/verify-status/" +
                                detail.transactionId,
                              { method: "POST" },
                            );
                            const j = await r.json();
                            if (!r.ok)
                              throw Error(
                                j.error?.message || "Verification failed",
                              );
                            await open("transactions", detail.transactionId);
                            setNotice(j.data.status);
                          } catch (e) {
                            setError((e as Error).message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Verify external status
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
            {(mode === "create" || mode === "edit") && (
              <form className="panel form" onSubmit={submit}>
                {formKeys.map((k) => (
                  <label key={k}>
                    {labels[k] || k}
                    {options[k] ? (
                      <select
                        required
                        value={form[k] ?? ""}
                        onChange={(e) =>
                          setForm({ ...form, [k]: e.target.value })
                        }
                      >
                        <option value="">Select</option>
                        {options[k].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        type={k === "contactEmail" ? "email" : "text"}
                        inputMode={k.endsWith("Minor") ? "decimal" : undefined}
                        value={form[k] ?? ""}
                        onChange={(e) =>
                          setForm({ ...form, [k]: e.target.value })
                        }
                      />
                    )}
                  </label>
                ))}
                <button disabled={busy}>
                  {busy ? "Saving…" : "Save record"}
                </button>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
}
