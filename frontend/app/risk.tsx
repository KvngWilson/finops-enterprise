"use client";
import { useEffect, useState, useRef } from "react";
import { secureFetch, type Identity } from "./security";
type Data = Record<string, any>;
async function api(path: string, method = "GET", body?: Data, key?: string) {
  const r = await secureFetch("/api/v1" + path, {
    method,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error?.message || "Request failed");
  return j;
}
export default function RiskWorkspace({ user }: { user: Identity }) {
  const [tab, setTab] = useState("risk-assessments"),
    [rows, setRows] = useState<Data[]>([]),
    [actors, setActors] = useState<Data[]>([]),
    [actor, setActor] = useState(user.id),
    [detail, setDetail] = useState<Data | null>(null),
    [dashboard, setDashboard] = useState<Data>({}),
    [approval, setApproval] = useState<Data>({}),
    [error, setError] = useState(""),
    [comments, setComments] = useState(""),
    [name, setName] = useState(""),
    [policyId, setPolicyId] = useState(""),
    [policyJson, setPolicyJson] = useState(""),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1);
  const retry = useRef({ payload: "", key: "" });
  async function load() {
    const [list, a, d, w] = await Promise.all([
      api("/" + tab + "?page=" + page + "&pageSize=10"),
      api("/workflow-actors"),
      api("/risk/dashboard"),
      api("/approvals/dashboard"),
    ]);
    setRows(list.data);
    setPages(list.pagination?.totalPages || 1);
    setActors(a.data);
    setDashboard(d.data);
    setApproval(w.data);
  }
  useEffect(() => {
    setDetail(null);
    setError("");
    load().catch((e) => setError(e.message));
  }, [tab, page]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const keyOf = (r: Data) => r.policyKey || r.assessmentId || r.workflowId;
  async function open(r: Data) {
    const j = await api("/" + tab + "/" + encodeURIComponent(keyOf(r)));
    setDetail(j.data);
    setPolicyJson(
      JSON.stringify(
        {
          rules: j.data.rules,
          thresholds: j.data.thresholds,
          currencies: j.data.currencies,
          name: j.data.name,
          description: j.data.description,
        },
        null,
        2,
      ),
    );
  }
  function canDecide(d: Data) {
    const level = d.transaction?.riskLevel,
      stage = d.currentStage;
    const p =
      level === "Medium"
        ? "approvals.medium.decide"
        : level === "High"
          ? "approvals.high.stage" + stage
          : level === "Critical"
            ? "approvals.critical.stage" + stage
            : "";
    return (
      user.permissions.includes(p) &&
      !d.decisions?.some(
        (x: Data) =>
          x.actorId === user.id &&
          ["Approved", "Rejected"].includes(x.decision),
      )
    );
  }
  async function decide(decision: string) {
    if (!detail) return;
    const path = "/approval-workflows/" + detail.workflowId + "/decisions";
    const body = { actorId: actor, decision, comments };
    const payload = JSON.stringify({ path, body });
    if (retry.current.payload !== payload)
      retry.current = { payload, key: crypto.randomUUID() };
    await api(path, "POST", body, retry.current.key);
    retry.current = { payload: "", key: "" };
    setComments("");
    await open(detail);
  }
  return (
    <section className="panel">
      <h2>Risk and approval operations</h2>
      <p>
        Authenticated reviewer: {user.firstName} {user.lastName}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="cards">
        {Object.entries(dashboard.byRiskLevel || {}).map(([k, v]) => (
          <article key={k}>
            <small>{k}</small>
            <strong>{String(v)}</strong>
          </article>
        ))}
        {["Pending", "InReview", "Approved", "Rejected", "Escalated"].map(
          (k) => (
            <article key={k}>
              <small>{k} workflows</small>
              <strong>{approval[k] ?? "—"}</strong>
            </article>
          ),
        )}
      </div>
      <div className="actions">
        {["risk-assessments", "approval-workflows", "risk-policies"].map(
          (k) => (
            <button
              className={tab === k ? "" : "secondary"}
              key={k}
              onClick={() => {
                setTab(k);
                setPage(1);
              }}
            >
              {k.replaceAll("-", " ")}
            </button>
          ),
        )}
        <button className="secondary" onClick={() => run(async () => {})}>
          Refresh
        </button>
      </div>
      <label>
        Workflow actor{" "}
        <select
          value={actor}
          disabled
          onChange={(e) => setActor(e.target.value)}
        >
          <option value="">Select actor</option>
          {actors.map((a) => (
            <option key={a.actorId} value={a.actorId}>
              {a.name} — {a.role}
            </option>
          ))}
        </select>
      </label>
      {tab === "risk-policies" &&
        user.permissions.includes("risk.policies.create") && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await api("/risk-policies", "POST", {
                  actorId: actor,
                  policyId,
                  name,
                });
                setName("");
                setPolicyId("");
              });
            }}
          >
            <h3>Create policy draft</h3>
            <input
              required
              placeholder="RISK-POLICY-CUSTOM"
              value={policyId}
              onChange={(e) => setPolicyId(e.target.value)}
            />
            <input
              required
              placeholder="Policy name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button disabled={busy || !actor}>Create draft</button>
          </form>
        )}
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Record</th>
              <th>Risk / version</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={keyOf(r)}>
                <td>
                  {r.name || r.transaction?.referenceNumber || r.transactionId}
                </td>
                <td>
                  {r.riskLevel || r.transaction?.riskLevel || r.version}{" "}
                  {r.riskScore ?? r.transaction?.riskScore ?? ""}
                </td>
                <td>
                  {r.status ||
                    (r.approvalRequired ? "Approval required" : "No approval")}
                </td>
                <td>
                  <button disabled={busy} onClick={() => run(() => open(r))}>
                    View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
          Previous
        </button>
        <span>
          {page} / {pages}
        </span>
        <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
          Next
        </button>
      </div>
      {detail && (
        <div>
          <h3>Record details and audit evidence</h3>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {JSON.stringify(detail, null, 2)}
          </pre>
          {tab === "approval-workflows" &&
            canDecide(detail) &&
            ["Pending", "InReview", "Escalated"].includes(detail.status) && (
              <>
                <label>
                  Decision comments{" "}
                  <textarea
                    value={comments}
                    onChange={(e) => setComments(e.target.value)}
                  />
                </label>
                <div className="actions">
                  {[
                    "Approved",
                    "Rejected",
                    ...(user.permissions.includes("approvals.escalate")
                      ? ["Escalated"]
                      : []),
                  ].map((d) => (
                    <button
                      key={d}
                      disabled={busy || !actor}
                      onClick={() => run(() => decide(d))}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </>
            )}
          {tab === "risk-policies" &&
            user.permissions.includes("risk.policies.create") &&
            detail.status === "Draft" && (
              <>
                <label>
                  Draft policy configuration (JSON)
                  <textarea
                    rows={18}
                    style={{ width: "100%" }}
                    value={policyJson}
                    onChange={(e) => setPolicyJson(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy || !actor}
                  onClick={() =>
                    run(async () => {
                      await api("/risk-policies/" + detail.policyKey, "PUT", {
                        ...JSON.parse(policyJson),
                        actorId: actor,
                      });
                      await open(detail);
                    })
                  }
                >
                  Save draft
                </button>{" "}
                <button
                  disabled={busy || !actor}
                  onClick={() =>
                    run(async () => {
                      await api(
                        "/risk-policies/" + detail.policyKey + "/activate",
                        "POST",
                        { actorId: actor },
                      );
                      await open(detail);
                    })
                  }
                >
                  Activate policy
                </button>
              </>
            )}
        </div>
      )}
    </section>
  );
}
