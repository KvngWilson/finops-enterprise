"use client";
import { useEffect, useState, useRef } from "react";
import { Fields, Pager, Status, human, Modal } from "./ui";
import PolicyEditor from "./policy-editor";
import { ReportChart } from "./charts";
import { MetricStrip } from "./workspace";
import { ApprovalPolicyAdmin } from "./ApprovalPolicyAdmin";
import { RiskAnalytics } from "./RiskAnalytics";
import { RiskPreview } from "./operations/RiskPreview";
import { ApprovalPolicyDirectory, type ApprovalPolicy } from "./approval-policy-directory";
import { requestJson, type Identity } from "./auth/client";
type Data = Record<string, any>;
const api = (path: string, method = "GET", body?: Data, key?: string) =>
  requestJson("/api/v1" + path, {
    method,
    ...(key ? { headers: { "Idempotency-Key": key } } : {}),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
export default function RiskWorkspace({
  user,
  initialTab = "risk-assessments",
  initialId,
  onTab,
  onRecord,
}: {
  user: Identity;
  initialTab?: string;
  initialId?: string;
  onTab?: (tab: string) => void;
  onRecord?: (id: string) => void;
}) {
  const [tab, setTab] = useState(initialTab),
    [filters, setFilters] = useState<Record<string, string>>({}),
    [applied, setApplied] = useState<Record<string, string>>({}),
    [rows, setRows] = useState<Data[]>([]),
    [detail, setDetail] = useState<Data | null>(null),
    [dashboard, setDashboard] = useState<Data>({}),
    [approval, setApproval] = useState<Data>({}),
    [error, setError] = useState(""),
    [comments, setComments] = useState(""),
    [name, setName] = useState(""),
    [policyId, setPolicyId] = useState(""),
    [approvalPolicies, setApprovalPolicies] = useState<ApprovalPolicy[]>([]),
    [decisionPrompt, setDecisionPrompt] = useState(""),
    [versions, setVersions] = useState<Data[]>([]),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1);
  const actor = user.id;
  const initialRecord = useRef(initialId);
  const loadGeneration = useRef(0);
  const retry = useRef({ payload: "", key: "" });
  async function load() {
    const generation = ++loadGeneration.current;
    const can = (p: string) => user.permissions.includes(p);
    const query = new URLSearchParams({
      page: String(page),
      pageSize: "10",
      ...Object.fromEntries(Object.entries(applied).filter(([, v]) => v)),
    });
    const [list, d, w] = await Promise.all([
      api("/" + tab + "?" + query),
      can("risk.assessments.read")
        ? api("/risk/dashboard")
        : Promise.resolve({ data: {} }),
      can("approvals.read")
        ? api("/approvals/dashboard")
        : Promise.resolve({ data: {} }),
    ]);
    const policies =
      tab === "approval-workflows" && can("approvals.read")
        ? (await api("/approvals/policies")).data
        : [];
    if (generation !== loadGeneration.current) return;
    setApprovalPolicies(policies);
    setRows(list.data);
    setPages(list.pagination?.totalPages || 1);
    setDashboard(d.data);
    setApproval(w.data);
  }
  useEffect(() => {
    setDetail(null);
    setError("");
    let active = true;
    load()
      .then(() => {
        const id = initialRecord.current;
        if (active && id) {
          initialRecord.current = undefined;
          return open(
            tab === "risk-policies"
              ? { policyKey: id }
              : tab === "approval-workflows"
                ? { workflowId: id }
                : { assessmentId: id },
          );
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      loadGeneration.current++;
    };
  }, [tab, page, applied]);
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
    onRecord?.(keyOf(r));
    if (tab === "risk-policies") {
      const result = await api(
        "/risk-policies?pageSize=100&policyId=" +
          encodeURIComponent(j.data.policyId),
      );
      setVersions(
        result.data.filter((v: Data) => v.policyId === j.data.policyId),
      );
    }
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
      <h1>
        {tab === "approval-workflows"
          ? "Approval Management"
          : tab === "risk-policies"
            ? "Risk Policies"
            : "Risk Management"}
      </h1>
      <p>
        Authenticated reviewer: {user.firstName} {user.lastName}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {tab !== "approval-workflows" && <MetricStrip label="Risk overview" items={[
        {label:"Assessments",value:dashboard.totalAssessments},
        {label:"High & critical",value:dashboard.highAndCritical,tone:"red"},
        {label:"Pending approvals",value:dashboard.pendingApprovals,tone:"amber"},
        ...Object.entries(dashboard.byRiskLevel || {}).map(([k,v])=>({label:k,value:String(v)})),
      ]}/>}
      {tab === "approval-workflows" && <MetricStrip label="Approval overview" items={[
        {label:"Total workflows",value:approval.totalWorkflows},
        {label:"Pending",value:approval.Pending,tone:"amber"}, {label:"In review",value:approval.InReview},
        {label:"Approved",value:approval.Approved,tone:"green"}, {label:"Rejected",value:approval.Rejected,tone:"red"},
        {label:"Escalated",value:approval.Escalated,tone:"amber"}, {label:"Overdue",value:approval.overdue,tone:"red"},
      ]}/>}
      {tab === "approval-workflows" && <div className="ui-tabs" aria-label="Approval views">{[{label:"All workflows",query:{}},{label:"Pending queue",query:{queue:"true"}},{label:"Overdue",query:{overdue:"true"}},{label:"Approved",query:{status:"Approved"}},{label:"Rejected",query:{status:"Rejected"}}].map(view=><button type="button" key={view.label} className="secondary" aria-pressed={Object.entries(view.query).every(([k,v])=>applied[k]===v) && (Object.keys(view.query).length>0 || (!applied.queue && !applied.status && !applied.overdue))} onClick={()=>{const next:Record<string,string>={...applied};delete next.status;delete next.queue;delete next.overdue;Object.assign(next,view.query);setFilters(next);setApplied(next);setPage(1);}}>{view.label}</button>)}</div>}
      {tab === "approval-workflows" ? (
        <div className="ui-detail-grid">
          <ReportChart
            title="Approval workload"
            values={Object.fromEntries(
              ["Pending", "InReview", "Approved", "Rejected", "Escalated"].map(
                (k) => [k, Number(approval[k] || 0)],
              ),
            )}
          />
          <section className="panel">
            <h2>Processing metrics</h2>
            <Fields
              record={{
                totalWorkflows: approval.totalWorkflows,
                highRiskPending: approval.highRiskPending,
                averageCompletionMinutes:
                  approval.averageCompletionMs == null
                    ? null
                    : (approval.averageCompletionMs / 60000).toFixed(1),
              }}
              keys={[
                "totalWorkflows",
                "highRiskPending",
                "averageCompletionMinutes",
              ]}
            />
          </section>
        </div>
      ) : (
        <div className="ui-detail-grid">
          <ReportChart
            title="Risk distribution"
            values={dashboard.byRiskLevel || {}}
          />
          <ReportChart
            title="Risk trend (last 14 days)"
            values={dashboard.dailyTrend || {}}
          />
          <ReportChart
            title="Pending approvals by risk level"
            values={dashboard.approvalsByRiskLevel || {}}
          />
        </div>
      )}
      <div className="actions">
        {["risk-assessments", "approval-workflows", "risk-policies"]
          .filter((k) =>
            user.permissions.includes(
              k === "risk-assessments"
                ? "risk.assessments.read"
                : k === "risk-policies"
                  ? "risk.policies.read"
                  : "approvals.read",
            ),
          )
          .map((k) => (
            <button
              className={tab === k ? "" : "secondary"}
              key={k}
              onClick={() => {
                if (onTab) {
                  onTab(k);
                  return;
                }
                setTab(k);
                setFilters({});
                setApplied({});
                setPage(1);
              }}
            >
              {k.replaceAll("-", " ")}
            </button>
          ))}
        <button className="secondary" onClick={() => run(async () => {})}>
          Refresh
        </button>
      </div>
      <p className="ui-muted">
        Actions are attributed to the authenticated user.
      </p>
      {tab === "risk-assessments" && user.permissions.includes("risk.assessments.read") && <><RiskPreview/><RiskAnalytics canAcknowledge={user.permissions.includes("risk.alerts.acknowledge")}/></>}
      {tab === "risk-policies" &&
        user.permissions.includes("risk.policies.create") && (
          <form
            className="panel form ui-entity-form"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const created = await api("/risk-policies", "POST", {
                  actorId: actor,
                  policyId,
                  name,
                });
                setName("");
                setPolicyId("");
                await open(created.data);
              });
            }}
          >
            <h3>Create policy draft</h3>
            <label>
              Policy identifier
              <input
                required
                pattern="[A-Z0-9][A-Z0-9_-]{2,79}"
                placeholder="RISK-POLICY-CUSTOM"
                value={policyId}
                onChange={(e) => setPolicyId(e.target.value)}
              />
            </label>
            <label>
              Policy name
              <input
                required
                placeholder="Policy name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button disabled={busy || !actor}>Create draft</button>
          </form>
        )}
      {tab === "approval-workflows" && <><ApprovalPolicyDirectory policies={approvalPolicies}/>{user.permissions.includes("approvals.policies.manage") && <ApprovalPolicyAdmin policies={approvalPolicies} onChange={load}/>}</>}
      {tab !== "risk-policies" && (
        <form
          className="filters"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setApplied({ ...filters });
          }}
        >
          <label>
            Search reference
            <input
              value={filters.search || ""}
              onChange={(e) =>
                setFilters({ ...filters, search: e.target.value })
              }
            />
          </label>
          <label>
            Risk level
            <select
              value={filters.riskLevel || ""}
              onChange={(e) =>
                setFilters({ ...filters, riskLevel: e.target.value })
              }
            >
              <option value="">All levels</option>
              {["Low", "Medium", "High", "Critical"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {["from", "to"].map((k) => (
            <label key={k}>
              {human(k)}
              <input
                type="date"
                value={filters[k] || ""}
                onChange={(e) =>
                  setFilters({ ...filters, [k]: e.target.value })
                }
              />
            </label>
          ))}
          {tab === "approval-workflows" && (
            <>
              <label>
                Workflow status
                <select
                  value={filters.status || ""}
                  onChange={(e) =>
                    setFilters({ ...filters, status: e.target.value })
                  }
                >
                  <option value="">All statuses</option>
                  {[
                    "Pending",
                    "InReview",
                    "Approved",
                    "Rejected",
                    "Escalated",
                    "Cancelled",
                  ].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={filters.queue === "true"}
                  onChange={(e) =>
                    setFilters({
                      ...filters,
                      queue: e.target.checked ? "true" : "",
                    })
                  }
                />
                Pending queue only
              </label>
            </>
          )}
          <button>Apply filters</button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setFilters({});
              setApplied({});
              setPage(1);
            }}
          >
            Clear
          </button>
        </form>
      )}
      <h2>
        {tab === "risk-assessments"
          ? "Risk Assessments"
          : tab === "risk-policies"
            ? "Risk Policy Directory"
            : "Approval Queue and History"}
      </h2>
      <div className="tablewrap">
        <table aria-label={tab === "risk-assessments" ? "Risk assessments" : tab === "risk-policies" ? "Risk policies" : "Approval workflows"}>
          <thead>
            <tr>
              <th>Record</th>
              <th>Risk / version</th>
              <th>Date</th>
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
                <td>{r.assessedAt || r.updatedAt || r.effectiveFrom || "—"}</td>
                <td>
                  {r.status ||
                    (r.approvalRequired ? "Approval required" : "No approval")}
                </td>
                <td>
                  <button aria-current={detail && keyOf(detail) === keyOf(r) ? "true" : undefined} disabled={busy} onClick={() => run(() => open(r))}>
                    View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} onChange={setPage} />
      {decisionPrompt && (
        <Modal
          title={"Confirm " + decisionPrompt.toLowerCase() + " decision"}
          onClose={() => setDecisionPrompt("")}
        >
          <p>{comments || "No comments entered."}</p>
          <div className="actions">
            <button className="secondary" onClick={() => setDecisionPrompt("")}>
              Cancel
            </button>
            <button
              disabled={busy}
              onClick={() => {
                const decision = decisionPrompt;
                setDecisionPrompt("");
                void run(() => decide(decision));
              }}
            >
              Confirm decision
            </button>
          </div>
        </Modal>
      )}
      {detail && (
        <div className="ux-selected-record">
          <div className="actions">
            <h2>{tab === "risk-assessments" ? "Risk assessment details" : "Record details"}</h2>
            <button
              className="secondary"
              onClick={() => {
                setDetail(null);
                onRecord?.("");
              }}
            >
              Close details
            </button>
          </div>
          {tab === "risk-assessments" ? (
            <>
              <div className="cards">
                <article>
                  <small>Risk score</small>
                  <strong>{detail.riskScore}/100</strong>
                </article>
                <article>
                  <small>Risk classification</small>
                  <strong>
                    <Status value={detail.riskLevel} />
                  </strong>
                </article>
              </div>
              <Fields
                record={detail}
                keys={[
                  "assessmentId",
                  "transactionId",
                  "policyId",
                  "policyVersion",
                  "approvalRequired",
                  "assessedAt",
                  "rawScore",
                ]}
              />
              <h3>Triggered rules</h3>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Rule</th>
                      <th>Description</th>
                      <th>Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.triggeredRules || []).map((x: Data) => (
                      <tr key={x.ruleId}>
                        <td>{x.ruleId}</td>
                        <td>{x.reason || x.description || x.condition}</td>
                        <td>{x.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3>Evaluated inputs</h3>
              <Fields
                record={detail.evaluatedInputs || {}}
                keys={Object.keys(detail.evaluatedInputs || {})}
              />
            </>
          ) : (
            <Fields
              record={detail}
              keys={Object.keys(detail).filter(
                (k) => k !== "_id" && typeof detail[k] !== "object",
              )}
            />
          )}
          {tab === "approval-workflows" && (
            <>
              <h3>Transaction information</h3>
              <Fields
                record={detail.transaction || {}}
                keys={[
                  "referenceNumber",
                  "currency",
                  "amountMinor",
                  "riskLevel",
                  "riskScore",
                  "approvalStatus",
                ]}
              />
              <h3>Approval matrix</h3><p>Workflow deadline: {detail.dueAt || "Not configured for this policy version"}. Expiry does not bypass required approvals.</p>
              {(detail.requiredStages || []).length > 0 && <div className="ux-approval-stages">{detail.requiredStages.map((s:Data)=><section key={s.stageNumber} className="ux-summary"><strong>Stage {s.stageNumber}</strong><p>{human(s.requiredRole)}</p><Status value={s.status}/></section>)}</div>}
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Stage</th>
                      <th>Reviewer role</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.requiredStages || []).map((s: Data) => (
                      <tr key={s.stageNumber}>
                        <td>{s.stageNumber}</td>
                        <td>{s.requiredRole}</td>
                        <td>
                          <Status value={s.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3>Decision history</h3>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Stage</th>
                      <th>Actor</th>
                      <th>Decision</th>
                      <th>Comments</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.decisions || []).map((d: Data, i: number) => (
                      <tr key={d.decisionId || i}>
                        <td>{d.stageNumber}</td>
                        <td>{d.actorId}</td>
                        <td>
                          <Status value={d.decision} />
                        </td>
                        <td>{d.comments}</td>
                        <td>{d.decidedAt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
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
                      onClick={() => setDecisionPrompt(d)}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </>
            )}
          {tab === "risk-policies" && (
            <PolicyEditor
              key={detail.policyKey + ":" + detail.updatedAt}
              policy={detail}
              versions={versions}
              busy={busy}
              editable={
                detail.status === "Draft" &&
                user.permissions.includes("risk.policies.update")
              }
              activate={
                detail.status === "Draft" &&
                user.permissions.includes("risk.policies.activate")
              }
              onSave={(data) =>
                void run(async () => {
                  await api("/risk-policies/" + detail.policyKey, "PUT", {
                    ...data,
                    actorId: actor,
                  });
                  await open(detail);
                })
              }
              onActivate={() =>
                void run(async () => {
                  await api(
                    "/risk-policies/" + detail.policyKey + "/activate",
                    "POST",
                    { actorId: actor },
                  );
                  await open(detail);
                })
              }
            />
          )}
        </div>
      )}
    </section>
  );
}
