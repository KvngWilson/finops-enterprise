"use client";
import { useEffect, useRef, useState } from "react";
import RiskWorkspace from "./risk";
import { ReportingIntegrationWorkspace } from "./reporting-integrations";
import SecurityWorkspace from "./security";
import type { Identity } from "./auth/client";
import type { FormEvent } from "react";
import {
  cents,
  type RecordData,
  type Entity,
  type Section,
} from "./operations/model";
import { RecordsTable } from "./operations/RecordsTable";
import { Dashboard } from "./operations/Dashboard";
import { RecordsList } from "./operations/RecordsList";
import { EntityForm } from "./operations/EntityForm";
import { RecordDetail } from "./operations/RecordDetail";
import { PortalNavigation } from "./operations/PortalNavigation";
import { getMetadata, getDashboard, listRecords, getRecord, recordId, operationCommand, saveRecord, processTransaction, verifyTransaction } from "./operations/api";
import type { AccountRecord, ClientRecord, TransactionRecord, DashboardSummary, Metadata, OperationRecord } from "./operations/contracts";
export default function Portal({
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
    [rows, setRows] = useState<OperationRecord[]>([]),
    [summary, setSummary] = useState<Partial<DashboardSummary>>({}),
    [detailTab, setDetailTab] = useState("overview"),
    [transferAccounts, setTransferAccounts] = useState<AccountRecord[]>([]),
    [riskFilter, setRiskFilter] = useState(""),
    [approvalFilter, setApprovalFilter] = useState(""),
    [clientChoices, setClientChoices] = useState<ClientRecord[]>([]),
    [accountHistory, setAccountHistory] = useState<TransactionRecord[]>([]),
    [countryFilter, setCountryFilter] = useState(""),
    [detail, setDetail] = useState<RecordData | null>(null),
    [mode, setMode] = useState<"list" | "detail" | "create" | "edit">("list"),
    [form, setForm] = useState<RecordData>({}),
    [meta, setMeta] = useState<Partial<Metadata>>({}),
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
            action === "edit" && ((e === "clients" && can("clients.update")) || (e === "accounts" && can("accounts.update"))),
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
    getMetadata()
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
    const load = section === "dashboard"
      ? getDashboard(controller.signal).then((j) => { if (!controller.signal.aborted) setSummary(j.data); })
      : listRecords(section, params, controller.signal).then((j) => {
          if (controller.signal.aborted) return;
          setRows(j.data);
          setPages(j.pagination.totalPages);
          setTotal(j.pagination.total);
        });
    load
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
      listRecords("clients", new URLSearchParams({ pageSize: "100" }))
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
      listRecords("transactions", new URLSearchParams({ pageSize: "10", accountId: detail.accountId }), c.signal)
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
      listRecords("accounts", new URLSearchParams({ pageSize: "100", status: "Active" }), c.signal)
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
      const j = await getRecord(e, id);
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
      "/" + entity + "/" + encodeURIComponent(recordId(entity, detail)) + "/edit",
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
          "contactPhone", "legalAddress", "website", "contactName",
          ...(mode === "edit" ? ["status"] : []),
        ]
      : entity === "accounts"
        ? (mode === "edit" ? ["nickname"] : ["clientId", "accountType", "currency", "balanceMinor"])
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
      const command = operationCommand(entity, mode, form, mode === "edit" && detail ? recordId(entity, detail) : undefined);
      const json = JSON.stringify(command.body);
      if (command.entity === "transactions" && payload.current !== json) {
        idem.current = crypto.randomUUID();
        payload.current = json;
      }
      const j = await saveRecord(command, idem.current);
      await open(entity, recordId(entity, j.data));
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
      const j = await processTransaction(detail.transactionId);
      await open("transactions", detail.transactionId);
      setNotice(`Transaction ${j.data.status.toLowerCase()}`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function verifyExternal() {
    if (!detail) return;
    setBusy(true);
    try {
      const j = await verifyTransaction(detail.transactionId);
      await open("transactions", detail.transactionId);
      setNotice(j.data.status);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const table = (e: Entity, data: RecordData[]) => (
    <RecordsTable entity={e} data={data} own={own} busy={busy} onOpen={open} />
  );
  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <PortalNavigation
        own={own}
        can={can}
        analyticsSection={analyticsSection}
        securityOpen={securityOpen}
        riskOpen={riskOpen}
        section={section}
        navigate={navigate}
        riskTab={riskTab}
        navigateRisk={navigateRisk}
        navigateSecurity={navigateSecurity}
        securityTab={securityTab}
        navigateAnalytics={navigateAnalytics}
        logout={logout}
      />
      <main id="main-content" tabIndex={-1}>
        <div className="portal-topbar">
          <span className="ux-context">FinOps Enterprise <span aria-hidden="true">/</span> {analyticsSection ? (analyticsSection === "report" ? "Reporting" : "Integration Management") : securityOpen ? "Identity & access" : riskOpen ? "Risk & approvals" : section[0].toUpperCase() + section.slice(1)}</span>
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
                <Dashboard summary={summary} user={user} table={table} />
              ) : (
                <RecordsList
                  section={section}
                  entity={entity}
                  search={search}
                  setSearch={setSearch}
                  status={status}
                  setStatus={setStatus}
                  meta={meta}
                  industry={industry}
                  setIndustry={setIndustry}
                  options={options}
                  own={own}
                  clientChoices={clientChoices}
                  accountFilter={accountFilter}
                  setAccountFilter={setAccountFilter}
                  accountType={accountType}
                  setAccountType={setAccountType}
                  currency={currency}
                  setCurrency={setCurrency}
                  riskFilter={riskFilter}
                  setRiskFilter={setRiskFilter}
                  approvalFilter={approvalFilter}
                  setApprovalFilter={setApprovalFilter}
                  from={from}
                  setFrom={setFrom}
                  to={to}
                  setTo={setTo}
                  countryFilter={countryFilter}
                  setCountryFilter={setCountryFilter}
                  navigate={navigate}
                  setPage={setPage}
                  table={table}
                  rows={rows}
                  total={total}
                  page={page}
                  pages={pages}
                />
              ))}
            {mode === "detail" && detail && (
              <RecordDetail
                detail={detail}
                entity={entity}
                detailTab={detailTab}
                setDetailTab={setDetailTab}
                can={can}
                edit={edit}
                table={table}
                accountHistory={accountHistory}
                own={own}
                open={open}
                navigate={navigate}
                navigateRisk={navigateRisk}
                pathTo={pathTo}
                busy={busy}
                process={process}
                verifyExternal={verifyExternal}
              />
            )}
            {(mode === "create" || mode === "edit") && (
              <EntityForm
                key={entity + ":" + mode}
                submit={submit}
                mode={mode}
                entity={entity}
                formKeys={formKeys}
                transferErrors={transferErrors}
                form={form}
                transferAccounts={transferAccounts}
                setForm={setForm}
                source={source}
                destination={destination}
                clientChoices={clientChoices}
                options={options}
                navigate={navigate}
                section={section}
                busy={busy}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
