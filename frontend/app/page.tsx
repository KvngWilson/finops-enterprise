"use client";
import { useEffect, useRef, useState } from "react";
import { Pager, Fields, Tabs, Status } from "./ui";
import RiskWorkspace from "./risk";
import {
  ReportingIntegrationWorkspace,
  DashboardAnalytics,
  reports,
  reportNames,
} from "./reporting-integrations";
import SecurityWorkspace from "./security";
import { AuthGate } from "./auth/AuthGate";
import { requestJson, secureFetch, type Identity } from "./auth/client";
import type { FormEvent } from "react";
type RecordData = Record<string, any>;
type Entity = "clients" | "accounts" | "transactions";
type Section = Entity | "dashboard";
const api = "/api/v1";
const request = (path: string, options: RequestInit = {}) =>
  requestJson(api + path, options);
function cents(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw Error("Enter a nonnegative amount with at most two decimal places");
  const [w, f = ""] = s.split(".");
  const n = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("Amount too large");
  return Number(n);
}
function cash(n: number, c: string) {
  if (!Number.isSafeInteger(n)) return "Unavailable";
  const v = BigInt(n),
    abs = v < 0n ? -v : v;
  return `${c} ${v < 0n ? "-" : ""}${(abs / 100n).toLocaleString("en-CA")}.${(abs % 100n).toString().padStart(2, "0")}`;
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
  sourceAccountNumber: "From account",
  destinationAccountNumber: "To account",
  clientName: "Client",
  riskLevel: "Risk level",
  approvalStatus: "Approval",
  accountNumber: "Account",
  status: "Status",
  createdAt: "Created",
  processedAt: "Processed",
  rejectionReason: "Rejection reason",
};
const columns: Record<Entity, string[]> = {
  clients: [
    "companyName",
    "registrationNumber",
    "industry",
    "country",
    "status",
  ],
  accounts: [
    "accountNumber",
    "clientName",
    "accountType",
    "currency",
    "balanceMinor",
    "status",
  ],
  transactions: [
    "referenceNumber",
    "createdAt",
    "sourceAccountNumber",
    "destinationAccountNumber",
    "amountMinor",
    "currency",
    "status",
    "riskLevel",
    "approvalStatus",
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
  const [securityTab, setSecurityTab] = useState("profile");
  function navigateSecurity(tab: string, update = true) {
    navigationVersion.current++;
    setBusy(false);
    setAnalytics(null);
    setRiskOpen(false);
    setSecurityTab(tab);
    setSecurityOpen(true);
    if (update)
      pathTo(
        tab === "users"
          ? "/users"
          : tab === "roles"
            ? "/rbac"
            : "/settings/security",
      );
  }
  const [analyticsSection, setAnalytics] = useState<
    "integration" | "report" | null
  >(null);
  const [analyticsScreen, setAnalyticsScreen] = useState("overview");
  function navigateAnalytics(
    section: "integration" | "report",
    screen: string,
    update = true,
  ) {
    navigationVersion.current++;
    setBusy(false);
    if (update)
      pathTo(
        "/" +
          (section === "integration" ? "integrations" : "reports") +
          "/" +
          screen,
      );
    setAnalytics(section);
    setAnalyticsScreen(screen);
    setSecurityOpen(false);
    setRiskOpen(false);
  }
  const own = user.roles.includes("Customer"),
    can = (p: string) => user.permissions.includes(p);
  const [riskOpen, setRiskOpen] = useState(false);
  const [riskTab, setRiskTab] = useState("risk-assessments");
  const [riskId, setRiskId] = useState("");
  function navigateRisk(tab: string, update = true, recordId = "") {
    setRiskId(recordId);
    navigationVersion.current++;
    setBusy(false);
    setAnalytics(null);
    setSecurityOpen(false);
    setRiskTab(tab);
    setRiskOpen(true);
    if (update)
      pathTo(
        tab === "approval-workflows"
          ? "/approvals/queue"
          : tab === "risk-policies"
            ? "/risk/policies"
            : "/risk/assessments",
      );
  }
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
    [detailTab, setDetailTab] = useState("overview"),
    [transferAccounts, setTransferAccounts] = useState<RecordData[]>([]),
    [riskFilter, setRiskFilter] = useState(""),
    [approvalFilter, setApprovalFilter] = useState(""),
    [clientChoices, setClientChoices] = useState<RecordData[]>([]),
    [accountHistory, setAccountHistory] = useState<RecordData[]>([]),
    [countryFilter, setCountryFilter] = useState(""),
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
    [total, setTotal] = useState(0),
    [refresh, setRefresh] = useState(0);
  const navigationVersion = useRef(0);
  const lock = useRef(false),
    idem = useRef(""),
    payload = useRef("");
  const entity = section === "dashboard" ? "transactions" : section;
  function pathTo(path: string) {
    if (location.pathname !== path) history.pushState(null, "", path);
  }
  useEffect(() => {
    const restore = () => {
      const [, area, part, action] = location.pathname.split("/");
      if (["clients", "accounts", "transactions"].includes(area)) {
        const e = area as Entity;
        if (
          !can(
            e === "clients"
              ? "clients.read"
              : own
                ? e + ".own.read"
                : e + ".read",
          )
        )
          return;
        navigate(e, "", false);
        if (
          part === "new" &&
          can(e === "transactions" ? "transactions.own.create" : e + ".create")
        )
          create(e, false);
        else if (part && part !== "new")
          void open(
            e,
            decodeURIComponent(part),
            false,
            action === "edit" && e === "clients" && can("clients.update"),
          );
      } else if (area === "integrations" && !own && can("integrations.read"))
        navigateAnalytics(
          "integration",
          part === "configuration" && can("integrations.configure")
            ? part
            : part === "history"
              ? part
              : part === "detail" && action
                ? "detail/" + action
                : "overview",
          false,
        );
      else if (area === "reports" && can("reports.overview"))
        navigateAnalytics(
          "report",
          part && can("reports." + part) ? part : "overview",
          false,
        );
      else if (
        area === "risk" &&
        !own &&
        can(
          part === "policies" ? "risk.policies.read" : "risk.assessments.read",
        )
      )
        navigateRisk(
          part === "policies" ? "risk-policies" : "risk-assessments",
          false,
          action || "",
        );
      else if (area === "approvals" && !own && can("approvals.read"))
        navigateRisk("approval-workflows", false, action || "");
      else if (area === "users" && can("users.read"))
        navigateSecurity("users", false);
      else if (area === "rbac" && can("users.read") && can("roles.read"))
        navigateSecurity("roles", false);
      else if (area === "settings") navigateSecurity("profile", false);
      else if (!area && can("dashboard.read")) navigate("dashboard", "", false);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    request("/metadata")
      .then((j) => setMeta(j.data))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (mode !== "list" || analyticsSection || riskOpen || securityOpen) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), pageSize: "10" });
    if (search) params.set("search", search);
    if (status) params.set("status", status);
    if (section === "transactions") {
      if (currency) params.set("currency", currency);
      if (riskFilter) params.set("riskLevel", riskFilter);
      if (approvalFilter) params.set("approvalStatus", approvalFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (accountFilter) params.set("accountId", accountFilter);
    }
    if (section === "clients" && industry) params.set("industry", industry);
    if (section === "clients" && countryFilter)
      params.set("country", countryFilter);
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
          setTotal(j.pagination.total);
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
    analyticsSection,
    riskOpen,
    securityOpen,
    search,
    status,
    from,
    to,
    industry,
    countryFilter,
    riskFilter,
    approvalFilter,
    accountType,
    currency,
    accountFilter,
    page,
    refresh,
  ]);
  useEffect(() => {
    if (!own && can("clients.read") && section === "accounts")
      request("/clients?pageSize=100")
        .then((j) => setClientChoices(j.data))
        .catch(() => setClientChoices([]));
  }, [section, mode]);
  useEffect(() => {
    setAccountHistory([]);
    if (
      section === "accounts" &&
      mode === "detail" &&
      detail?.accountId &&
      can(own ? "transactions.own.read" : "transactions.read")
    ) {
      const c = new AbortController();
      request(
        "/transactions?pageSize=10&accountId=" +
          encodeURIComponent(detail.accountId),
        { signal: c.signal },
      )
        .then((j) => {
          if (!c.signal.aborted) setAccountHistory(j.data);
        })
        .catch((e) => {
          if (!c.signal.aborted) setError(e.message);
        });
      return () => c.abort();
    }
  }, [section, mode, detail?.accountId]);
  useEffect(() => {
    if (
      section === "transactions" &&
      mode === "create" &&
      can(own ? "accounts.own.read" : "accounts.read")
    ) {
      const c = new AbortController();
      request("/accounts?pageSize=100&status=Active", { signal: c.signal })
        .then((j) => {
          if (!c.signal.aborted) setTransferAccounts(j.data);
        })
        .catch(() => setTransferAccounts([]));
      return () => c.abort();
    }
  }, [section, mode]);
  const source = transferAccounts.find(
    (a) => a.accountId === form.sourceAccountId,
  );
  const destination = transferAccounts.find(
    (a) => a.accountId === form.destinationAccountId,
  );
  const transferErrors: Record<string, string> = {};
  if (entity === "transactions" && mode === "create") {
    if (
      form.sourceAccountId &&
      form.sourceAccountId === form.destinationAccountId
    )
      transferErrors.destinationAccountId =
        "Source and destination accounts must differ.";
    if (source && source.currency !== form.currency)
      transferErrors.currency = "Currency must match the source account.";
    if (destination && destination.currency !== form.currency)
      transferErrors.destinationAccountId =
        "Destination currency must match the transfer currency.";
    if (form.amountMinor !== undefined && form.amountMinor !== "") {
      try {
        const amount = cents(String(form.amountMinor));
        if (amount <= 0)
          transferErrors.amountMinor = "Amount must be greater than zero.";
        else if (source && amount > source.balanceMinor)
          transferErrors.amountMinor = "Amount exceeds available balance.";
      } catch (e) {
        transferErrors.amountMinor = (e as Error).message;
      }
    }
  }
  function navigate(s: Section, filter = "", update = true) {
    navigationVersion.current++;
    setBusy(false);
    if (update) pathTo(s === "dashboard" ? "/" : "/" + s);
    setAnalytics(null);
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
    setCountryFilter("");
    setRiskFilter("");
    setApprovalFilter("");
    setAccountType("");
    setCurrency("");
    setAccountFilter(filter);
    setPage(1);
    setError("");
    setNotice("");
  }
  async function open(e: Entity, id: string, update = true, editing = false) {
    const version = ++navigationVersion.current;
    setBusy(true);
    setError("");
    try {
      const j = await request(`/${e}/${encodeURIComponent(id)}`);
      if (version !== navigationVersion.current) return;
      setSection(e);
      setDetail(j.data);
      setDetailTab("overview");
      setMode(editing ? "edit" : "detail");
      if (editing) setForm({ ...j.data });
      if (update) pathTo("/" + e + "/" + encodeURIComponent(id));
    } catch (e: any) {
      if (version === navigationVersion.current) setError(e.message);
    } finally {
      if (version === navigationVersion.current) setBusy(false);
    }
  }
  function create(target: Entity = entity, update = true) {
    navigationVersion.current++;
    if (update) pathTo("/" + target + "/new");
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
    pathTo(
      "/" + entity + "/" + encodeURIComponent(detail[keys[entity]]) + "/edit",
    );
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
    if (lock.current || Object.keys(transferErrors).length) return;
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
    if (["status", "riskLevel", "approvalStatus", "externalStatus"].includes(k))
      return <Status value={v} />;
    if (k.endsWith("At"))
      return String(v).replace("T", " ").slice(0, 19) + " UTC";
    return String(v);
  }
  function table(e: Entity, data: RecordData[]) {
    const visible = columns[e].filter(
      (k) =>
        !(
          own &&
          [
            "clientName",
            "sourceAccountNumber",
            "destinationAccountNumber",
          ].includes(k)
        ),
    );
    return (
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              {visible.map((k) => (
                <th key={k}>{labels[k] || k}</th>
              ))}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r[keys[e]]}>
                {visible.map((k) => (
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
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            ◈
          </span>{" "}
          FinOps <small>ENTERPRISE</small>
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
                className={
                  !analyticsSection &&
                  !securityOpen &&
                  !riskOpen &&
                  section === s
                    ? "active"
                    : ""
                }
                aria-current={
                  !analyticsSection &&
                  !securityOpen &&
                  !riskOpen &&
                  section === s
                    ? "page"
                    : undefined
                }
                onClick={() => navigate(s)}
              >
                <span aria-hidden="true" className="nav-symbol">
                  {
                    {
                      dashboard: "▦",
                      clients: "♙",
                      accounts: "▤",
                      transactions: "⇄",
                    }[s]
                  }
                </span>
                {s[0].toUpperCase() + s.slice(1)}
              </button>
            ))}
          {!own && can("risk.assessments.read") && (
            <button
              className={
                riskOpen && riskTab === "risk-assessments" ? "active" : ""
              }
              onClick={() => navigateRisk("risk-assessments")}
            >
              Risk Management
            </button>
          )}
          {!own && can("risk.policies.read") && (
            <button
              className={
                riskOpen && riskTab === "risk-policies" ? "active" : ""
              }
              onClick={() => navigateRisk("risk-policies")}
            >
              Risk Policies
            </button>
          )}
          {!own && can("approvals.read") && (
            <button
              className={
                riskOpen && riskTab === "approval-workflows" ? "active" : ""
              }
              onClick={() => navigateRisk("approval-workflows")}
            >
              Approval Management
            </button>
          )}
          {can("users.read") && (
            <button
              onClick={() => navigateSecurity("users")}
              className={
                securityOpen && securityTab === "users" ? "active" : ""
              }
            >
              User Management
            </button>
          )}
          {can("users.read") && can("roles.read") && (
            <button
              onClick={() => navigateSecurity("roles")}
              className={
                securityOpen && securityTab === "roles" ? "active" : ""
              }
            >
              RBAC
            </button>
          )}
          <button
            onClick={() => navigateSecurity("profile")}
            className={
              securityOpen && securityTab === "profile" ? "active" : ""
            }
          >
            Identity &amp; security
          </button>
          {can("integrations.read") && !own && (
            <>
              <button
                className={analyticsSection === "integration" ? "active" : ""}
                onClick={() => navigateAnalytics("integration", "overview")}
              >
                Integration Management
              </button>
              {analyticsSection === "integration" && (
                <div className="analytics-subnav">
                  <button
                    onClick={() => navigateAnalytics("integration", "overview")}
                  >
                    Overview
                  </button>
                  {can("integrations.configure") && (
                    <button
                      onClick={() =>
                        navigateAnalytics("integration", "configuration")
                      }
                    >
                      Service Configuration
                    </button>
                  )}
                  <button
                    onClick={() => navigateAnalytics("integration", "history")}
                  >
                    Integration History
                  </button>
                </div>
              )}
            </>
          )}
          {can("reports.overview") && (
            <>
              <button
                className={analyticsSection === "report" ? "active" : ""}
                onClick={() => navigateAnalytics("report", "overview")}
              >
                Reporting
              </button>
              {analyticsSection === "report" && (
                <div className="analytics-subnav">
                  <button
                    onClick={() => navigateAnalytics("report", "overview")}
                  >
                    Overview
                  </button>
                  {reports
                    .filter((t) => can("reports." + t))
                    .map((t) => (
                      <button
                        key={t}
                        onClick={() => navigateAnalytics("report", t)}
                      >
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
      <main id="main-content" tabIndex={-1}>
        <div className="portal-topbar">
          <span>FinOps Enterprise / Operations</span>
          <div>
            <strong>
              {user.firstName} {user.lastName}
            </strong>
            <small>{user.roles.join(" · ")}</small>
          </div>
        </div>
        {analyticsSection ? (
          <ReportingIntegrationWorkspace
            key={analyticsSection + "/" + analyticsScreen}
            user={user}
            section={analyticsSection}
            screen={analyticsScreen}
            onNavigate={(screen) => navigateAnalytics(analyticsSection, screen)}
          />
        ) : securityOpen ? (
          <SecurityWorkspace
            key={securityTab}
            user={user}
            initialTab={securityTab}
          />
        ) : riskOpen ? (
          <RiskWorkspace
            key={riskTab + ":" + riskId}
            user={user}
            initialTab={riskTab}
            initialId={riskId}
            onTab={(tab) => navigateRisk(tab)}
            onRecord={(id) =>
              pathTo(
                (riskTab === "approval-workflows"
                  ? "/approvals/queue"
                  : riskTab === "risk-policies"
                    ? "/risk/policies"
                    : "/risk/assessments") +
                  (id ? "/" + encodeURIComponent(id) : ""),
              )
            }
          />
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
                    navigate(section);
                    setError("");
                    setNotice("");
                  }}
                >
                  Back to list
                </button>
              ) : section !== "dashboard" &&
                (section === "transactions"
                  ? can("transactions.own.create")
                  : section === "clients"
                    ? can("clients.create")
                    : can("accounts.create")) ? (
                <button onClick={() => create()}>
                  +{" "}
                  {section === "transactions"
                    ? "Create transfer"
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
                  <div className="ui-detail-grid">
                    <section className="panel">
                      <h2>Transactions by status</h2>
                      {Object.entries(summary.statusCounts || {}).map(
                        ([k, v]) => (
                          <div className="ui-meter" key={k}>
                            <Status value={k} />
                            <progress
                              value={Number(v)}
                              max={Math.max(1, summary.totalTransactions || 0)}
                            />
                            <strong>{String(v)}</strong>
                          </div>
                        ),
                      )}
                    </section>
                    <section className="panel">
                      <h2>Completed transactions</h2>
                      {Object.entries(
                        summary.completedVolumeByCurrency || {},
                      ).map(([k, v]) => (
                        <p key={k}>
                          <strong>{cash(Number(v), k)}</strong>
                        </p>
                      ))}
                      {!Object.keys(summary.completedVolumeByCurrency || {})
                        .length && <p>No completed volume.</p>}
                    </section>
                  </div>
                  <DashboardAnalytics user={user} />
                  <h2>Recent transactions</h2>
                  {table("transactions", summary.recentTransactions || [])}
                </>
              ) : (
                <>
                  <div className="filters">
                    {
                      <input
                        aria-label="Search"
                        placeholder={
                          section === "accounts"
                            ? "Search account number or client"
                            : "Search records"
                        }
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setPage(1);
                        }}
                      />
                    }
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
                        {!own && clientChoices.length > 0 && (
                          <select
                            aria-label="Client"
                            value={accountFilter}
                            onChange={(e) => {
                              setAccountFilter(e.target.value);
                              setPage(1);
                            }}
                          >
                            <option value="">All clients</option>
                            {clientChoices.map((c) => (
                              <option key={c.clientId} value={c.clientId}>
                                {c.companyName}
                              </option>
                            ))}
                          </select>
                        )}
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
                        <select
                          aria-label="Currency"
                          value={currency}
                          onChange={(e) => {
                            setCurrency(e.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">All currencies</option>
                          {options.currency.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                        {!own && (
                          <>
                            <select
                              aria-label="Risk level"
                              value={riskFilter}
                              onChange={(e) => {
                                setRiskFilter(e.target.value);
                                setPage(1);
                              }}
                            >
                              <option value="">All risk levels</option>
                              {["Low", "Medium", "High", "Critical"].map(
                                (x) => (
                                  <option key={x}>{x}</option>
                                ),
                              )}
                            </select>
                            <select
                              aria-label="Approval status"
                              value={approvalFilter}
                              onChange={(e) => {
                                setApprovalFilter(e.target.value);
                                setPage(1);
                              }}
                            >
                              <option value="">All approvals</option>
                              {[
                                "Pending",
                                "InReview",
                                "Approved",
                                "Rejected",
                                "Escalated",
                                "NotRequired",
                                "LegacyProtected",
                              ].map((x) => (
                                <option key={x}>{x}</option>
                              ))}
                            </select>
                          </>
                        )}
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
                    {section === "clients" && (
                      <select
                        aria-label="Country"
                        value={countryFilter}
                        onChange={(e) => {
                          setCountryFilter(e.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="">All countries</option>
                        {options.country.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    )}
                    <button
                      className="secondary"
                      onClick={() => navigate(section)}
                    >
                      Clear filters
                    </button>
                    {accountFilter && (
                      <button
                        className="secondary"
                        onClick={() => {
                          setAccountFilter("");
                          setPage(1);
                        }}
                      >
                        Clear related-record filter
                      </button>
                    )}
                  </div>
                  {table(entity, rows)}
                  <div className="ui-table-footer">
                    <span>
                      {total
                        ? `Showing ${(page - 1) * 10 + 1}–${Math.min(page * 10, total)} of ${total} records`
                        : "No records"}
                    </span>
                    <Pager page={page} pages={pages} onChange={setPage} />
                  </div>
                </>
              ))}
            {mode === "detail" && detail && (
              <section className="panel">
                <div className="actions">
                  <h2>
                    {detail.companyName ||
                      detail.accountNumber ||
                      detail.referenceNumber}
                  </h2>
                  <Status value={detail.status} />
                  {entity === "transactions" && (
                    <>
                      <Status value={detail.riskLevel} />
                      <Status value={detail.approvalStatus} />
                    </>
                  )}
                </div>
                {entity === "clients" && (
                  <Tabs
                    items={[
                      { id: "overview", label: "Overview" },
                      { id: "accounts", label: "Accounts" },
                      { id: "contact", label: "Contact information" },
                    ]}
                    value={detailTab}
                    onChange={setDetailTab}
                  />
                )}
                {entity === "accounts" && (
                  <Tabs
                    items={[
                      { id: "overview", label: "Overview" },
                      { id: "history", label: "Transaction history" },
                      { id: "details", label: "Account details" },
                    ]}
                    value={detailTab}
                    onChange={setDetailTab}
                  />
                )}
                {(entity === "transactions" ||
                  detailTab === "overview" ||
                  detailTab === "details") && (
                  <>
                    <h3>
                      {entity === "clients"
                        ? "Company information"
                        : entity === "accounts"
                          ? "Account information"
                          : "Transaction information"}
                    </h3>
                    <Fields
                      record={detail}
                      render={value}
                      keys={
                        entity === "clients"
                          ? [
                              "clientId",
                              "companyName",
                              "registrationNumber",
                              "industry",
                              "country",
                              "status",
                              "createdAt",
                              "updatedAt",
                            ]
                          : entity === "accounts"
                            ? [
                                "accountId",
                                "accountNumber",
                                "accountType",
                                "currency",
                                "balanceMinor",
                                "status",
                                "clientId",
                                "createdAt",
                              ]
                            : [
                                "transactionId",
                                "referenceNumber",
                                "amountMinor",
                                "currency",
                                "description",
                                "status",
                                "createdAt",
                                "processedAt",
                                "rejectionCode",
                                "rejectionReason",
                                "externalTransactionId",
                                "externalStatus",
                              ]
                      }
                    />
                  </>
                )}
                {entity === "clients" && detailTab === "contact" && (
                  <Fields
                    record={detail}
                    keys={["contactEmail", "contactPhone"]}
                  />
                )}
                {entity === "clients" && (
                  <>
                    {can("clients.update") && (
                      <button onClick={edit}>Edit client</button>
                    )}
                    {detailTab === "overview" && (
                      <div className="panel">
                        <h2>Accounts summary</h2>
                        <p>Total accounts: {detail.accounts?.length ?? 0}</p>
                        <p>
                          Active accounts:{" "}
                          {
                            (detail.accounts || []).filter(
                              (a: RecordData) => a.status === "Active",
                            ).length
                          }
                        </p>
                        <button
                          className="secondary"
                          onClick={() => setDetailTab("accounts")}
                        >
                          View accounts
                        </button>
                      </div>
                    )}
                    {detailTab === "accounts" && (
                      <>
                        <h2>Associated accounts</h2>
                        {table(
                          "accounts",
                          (detail.accounts || []).map((a: RecordData) => ({
                            ...a,
                            clientName: detail.companyName,
                          })),
                        )}
                      </>
                    )}
                  </>
                )}
                {entity === "accounts" && detailTab === "history" && (
                  <>
                    <h2>Recent transactions</h2>
                    {table("transactions", accountHistory)}
                  </>
                )}
                {entity === "accounts" && (
                  <div className="actions">
                    {!own && can("clients.read") && (
                      <button onClick={() => open("clients", detail.clientId)}>
                        View owner
                      </button>
                    )}
                    {can(
                      own ? "transactions.own.read" : "transactions.read",
                    ) && (
                      <button
                        onClick={() =>
                          navigate("transactions", detail.accountId)
                        }
                      >
                        View transaction history
                      </button>
                    )}
                  </div>
                )}
                {entity === "transactions" && (
                  <div className="ui-detail-grid">
                    <section className="panel">
                      <h2>Account details</h2>
                      {["sourceAccount", "destinationAccount"].map((k) => (
                        <div key={k}>
                          <h3>
                            {k === "sourceAccount"
                              ? "From account"
                              : "To account"}
                          </h3>
                          <p>
                            {detail[k]?.accountNumber ??
                              "Restricted or unavailable"}
                          </p>
                          {detail[k] && (
                            <Fields
                              record={detail[k]}
                              keys={["accountType", "currency", "status"]}
                            />
                          )}
                        </div>
                      ))}
                    </section>
                    <section className="panel">
                      <h2>Processing result</h2>
                      <Status value={detail.status} />
                      <p>
                        {(
                          {
                            Pending:
                              "Awaiting processing and applicable approvals.",
                            Processing:
                              "This transaction is currently being processed.",
                            Completed: "Internal ledger processing completed.",
                            Rejected:
                              "Transaction rejected; inspect the recorded reason.",
                          } as Record<string, string>
                        )[detail.status] ||
                          "Review the recorded transaction status."}
                      </p>
                      {detail.rejectionReason && (
                        <p role="alert">{detail.rejectionReason}</p>
                      )}
                      <Fields
                        record={detail}
                        keys={[
                          "riskScore",
                          "riskLevel",
                          "approvalStatus",
                          "externalStatus",
                        ]}
                      />
                    </section>
                  </div>
                )}
                {entity === "transactions" && (
                  <div className="actions">
                    {can(own ? "accounts.own.read" : "accounts.read") &&
                      (!own || detail.sourceAccount) && (
                        <button
                          className="secondary"
                          onClick={() =>
                            open("accounts", detail.sourceAccountId)
                          }
                        >
                          Source account
                        </button>
                      )}
                    {can(own ? "accounts.own.read" : "accounts.read") &&
                      (!own || detail.destinationAccount) && (
                        <button
                          className="secondary"
                          onClick={() =>
                            open("accounts", detail.destinationAccountId)
                          }
                        >
                          Destination account
                        </button>
                      )}
                    {!own &&
                      detail.riskAssessmentId &&
                      can("risk.assessments.read") && (
                        <button
                          className="secondary"
                          onClick={() => {
                            navigateRisk(
                              "risk-assessments",
                              false,
                              detail.riskAssessmentId,
                            );
                            pathTo(
                              "/risk/assessments/" +
                                encodeURIComponent(detail.riskAssessmentId),
                            );
                          }}
                        >
                          View risk assessment
                        </button>
                      )}
                    {!own &&
                      detail.approvalWorkflowId &&
                      can("approvals.read") && (
                        <button
                          className="secondary"
                          onClick={() => {
                            navigateRisk(
                              "approval-workflows",
                              false,
                              detail.approvalWorkflowId,
                            );
                            pathTo(
                              "/approvals/queue/" +
                                encodeURIComponent(detail.approvalWorkflowId),
                            );
                          }}
                        >
                          View approval workflow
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
              <form className="panel form ui-entity-form" onSubmit={submit}>
                <h2>
                  {mode === "edit" ? "Edit" : "Register"}{" "}
                  {entity === "clients"
                    ? "corporate client"
                    : entity === "accounts"
                      ? "financial account"
                      : "financial transfer"}
                </h2>
                {formKeys.map((k) => (
                  <label key={k}>
                    {labels[k] || k}
                    {entity === "transactions" &&
                    ["sourceAccountId", "destinationAccountId"].includes(k) ? (
                      <>
                        <input
                          required
                          aria-invalid={!!transferErrors[k]}
                          list="transfer-accounts"
                          value={form[k] ?? ""}
                          onChange={(e) => {
                            const a = transferAccounts.find(
                              (x) => x.accountId === e.target.value,
                            );
                            setForm({
                              ...form,
                              [k]: e.target.value,
                              ...(k === "sourceAccountId" && a
                                ? { currency: a.currency }
                                : {}),
                            });
                          }}
                        />
                        <small>
                          {(k === "sourceAccountId" ? source : destination)
                            ? "Balance: " +
                              cash(
                                (k === "sourceAccountId"
                                  ? source
                                  : destination)!.balanceMinor,
                                (k === "sourceAccountId"
                                  ? source
                                  : destination)!.currency,
                              )
                            : "Enter account ID or choose a listed account."}
                        </small>
                      </>
                    ) : k === "description" ? (
                      <>
                        <textarea
                          required
                          maxLength={250}
                          rows={3}
                          value={form[k] ?? ""}
                          onChange={(e) =>
                            setForm({ ...form, [k]: e.target.value })
                          }
                        />
                        <small>{String(form[k] ?? "").length}/250</small>
                      </>
                    ) : k === "clientId" && clientChoices.length > 0 ? (
                      <>
                        <input
                          required
                          list="client-choices"
                          value={form[k] ?? ""}
                          onChange={(e) =>
                            setForm({ ...form, [k]: e.target.value })
                          }
                        />
                        <datalist id="client-choices">
                          {clientChoices.map((c) => (
                            <option key={c.clientId} value={c.clientId}>
                              {c.companyName}
                            </option>
                          ))}
                        </datalist>
                      </>
                    ) : options[k] ? (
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
                        aria-invalid={!!transferErrors[k]}
                        inputMode={k.endsWith("Minor") ? "decimal" : undefined}
                        value={form[k] ?? ""}
                        onChange={(e) =>
                          setForm({ ...form, [k]: e.target.value })
                        }
                      />
                    )}
                    {transferErrors[k] && (
                      <small role="alert" className="field-error">
                        {transferErrors[k]}
                      </small>
                    )}
                  </label>
                ))}
                {entity === "transactions" && (
                  <>
                    <datalist id="transfer-accounts">
                      {transferAccounts.map((a) => (
                        <option key={a.accountId} value={a.accountId}>
                          {a.accountNumber} — {a.currency}
                        </option>
                      ))}
                    </datalist>
                    <p className="notice">
                      An idempotency key is reused when retrying the same
                      request. Risk and approval requirements are evaluated by
                      the server.
                    </p>
                  </>
                )}
                <div className="actions ui-form-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => navigate(section)}
                  >
                    Cancel
                  </button>
                  <button
                    disabled={busy || Object.keys(transferErrors).length > 0}
                  >
                    {busy
                      ? "Saving…"
                      : mode === "edit"
                        ? "Save changes"
                        : entity === "transactions"
                          ? "Create transfer"
                          : "Register " + entity.slice(0, -1)}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
}
