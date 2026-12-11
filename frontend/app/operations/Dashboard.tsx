"use client";
import type { RecordData, Entity } from "./model";
import type { ReactNode } from "react";
import { cash } from "./model";
import type { DashboardSummary } from "./contracts";
import { Status } from "../ui";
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
      <div className="cards">
        {([
          "totalClients",
          "activeClients",
          "totalAccounts",
          "activeAccounts",
          "totalTransactions",
          "pendingTransactions",
          "completedTransactions",
          "rejectedTransactions",
        ] as const).map((k) => (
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
  );
}
