"use client";
import type { RecordData, Entity } from "./model";
import type { ReactNode } from "react";
import { cash } from "./model";
import type { DashboardSummary } from "./contracts";
import { Status } from "../ui";
import { MetricStrip, WorkspaceSummary } from "../workspace";
import { DashboardAnalytics } from "../reporting-integrations";
import type { Identity } from "../auth/client";
export function Dashboard({
  summary,
  user,
  table,
}: {
  summary: Partial<DashboardSummary>;
  user: Identity;
  table: (e: Entity, rows: RecordData[]) => ReactNode;
}) {
  return (
    <>
      <MetricStrip label="Operations overview" items={[
        {label:"Clients",value:summary.totalClients}, {label:"Active clients",value:summary.activeClients,tone:"green"},
        {label:"Accounts",value:summary.totalAccounts}, {label:"Active accounts",value:summary.activeAccounts,tone:"green"},
        {label:"Transactions",value:summary.totalTransactions}, {label:"Pending",value:summary.pendingTransactions,tone:"amber"},
        {label:"Completed",value:summary.completedTransactions,tone:"green"}, {label:"Rejected",value:summary.rejectedTransactions,tone:"red"},
      ]} />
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
      <WorkspaceSummary title="Transaction lifecycle — current status counts">
        <div className="ux-lifecycle">{["Pending","Processing","Completed","Rejected"].map(status => <div key={status}><Status value={status}/><strong>{summary.statusCounts?.[status] ?? "—"}</strong></div>)}</div>
        <small>Counts reflect current statuses, not historical transitions.</small>
      </WorkspaceSummary>
      <DashboardAnalytics user={user} />
      <h2>Recent transactions</h2>
      {table("transactions", summary.recentTransactions || [])}
    </>
  );
}
