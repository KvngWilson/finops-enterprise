"use client";
import type { Section } from "./model";
import { reports, reportNames } from "../reporting-integrations";
export function PortalNavigation({
  own,
  can,
  analyticsSection,
  securityOpen,
  riskOpen,
  section,
  navigate,
  riskTab,
  navigateRisk,
  navigateSecurity,
  securityTab,
  navigateAnalytics,
  logout,
}: {
  own: boolean;
  can: (permission: string) => boolean;
  analyticsSection: "integration" | "report" | null;
  securityOpen: boolean;
  riskOpen: boolean;
  section: Section;
  navigate: (section: Section) => void;
  riskTab: string;
  navigateRisk: (tab: string) => void;
  navigateSecurity: (tab: string) => void;
  securityTab: string;
  navigateAnalytics: (section: "integration" | "report", screen: string) => void;
  logout: () => Promise<void>;
}) {
  return (
    <aside>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          ◈
        </span>{" "}
        FinOps <small>ENTERPRISE</small>
      </div>
      <p>Northbridge Commercial Bank</p>
      <nav aria-label="Primary navigation">
        <span className="nav-group-label">WORKSPACE</span>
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
      <div className="foot">Financial operations platform</div>
    </aside>
  );
}
