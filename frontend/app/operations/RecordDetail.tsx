"use client";
import { TransactionDocuments } from "./TransactionDocuments";
import { MetricStrip } from "../workspace";
import { cash } from "./model";
import type { ReactNode } from "react";
import { Fields, Tabs, Status } from "../ui";
import type { RecordData, Entity, Section } from "./model";
import { value } from "./RecordsTable";
export function RecordDetail({
  detail,
  entity,
  detailTab,
  setDetailTab,
  can,
  edit,
  table,
  accountHistory,
  own,
  open,
  navigate,
  navigateRisk,
  pathTo,
  busy,
  process,
  verifyExternal,
}: {
  detail: RecordData;
  entity: Entity;
  detailTab: string;
  setDetailTab: (tab: string) => void;
  can: (permission: string) => boolean;
  edit: () => void;
  table: (entity: Entity, rows: RecordData[]) => ReactNode;
  accountHistory: RecordData[];
  own: boolean;
  open: (entity: Entity, id: string) => void;
  navigate: (section: Section, filter?: string) => void;
  navigateRisk: (tab: string, update?: boolean, id?: string) => void;
  pathTo: (path: string) => void;
  busy: boolean;
  process: () => void;
  verifyExternal: () => void;
}) {
  return (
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
      {entity === "transactions" && !own && can("documents.read") && <TransactionDocuments key={detail.transactionId} transactionId={detail.transactionId} writable={can("documents.create")}/>}
      {entity === "clients" && <MetricStrip label="Client summary" items={[
        {label:"Status",value:<Status value={detail.status}/>},
        {label:"Industry",value:detail.industry},
        {label:"Country",value:detail.country},
        {label:"Associated accounts",value:Array.isArray(detail.accounts) ? detail.accounts.length : undefined},
      ]}/>}
      {entity === "accounts" && !own && can("accounts.update") && <button onClick={edit}>Edit account settings</button>}
      {entity === "accounts" && <MetricStrip label="Account summary" items={[
        {label:"Current balance",value:cash(detail.balanceMinor,detail.currency)},
        {label:"Currency",value:detail.currency}, {label:"Account type",value:detail.accountType},
        {label:"Status",value:<Status value={detail.status}/>},
      ]}/>}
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
                    "companyName", "legalAddress", "website", "contactName",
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
                      "accountNumber", "nickname",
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
      {entity === "transactions" && <MetricStrip label="Transaction summary" items={[
        {label:"Amount",value:cash(detail.amountMinor,detail.currency)}, {label:"Financial status",value:<Status value={detail.status}/>},
        ...(!own ? [{label:"Risk level",value:<Status value={detail.riskLevel}/>},{label:"Approval",value:<Status value={detail.approvalStatus}/>}]:[]),
      ]}/>}
      {entity === "transactions" && <section className="ux-summary"><h3>Recorded transaction milestones</h3><ol className="ux-timeline"><li><strong>Created</strong><span>{detail.createdAt || "Unavailable"}</span></li>{detail.processedAt && <li><strong>Processed</strong><span>{detail.processedAt}</span></li>}<li><strong>Current status</strong><Status value={detail.status}/></li></ol><small>Recorded timestamps only; not a complete audit trail.</small></section>}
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
              onClick={verifyExternal}
            >
              Verify external status
            </button>
          )}
        </div>
      )}
    </section>
  );
}
