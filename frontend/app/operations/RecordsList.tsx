"use client";
import type { RecordData, Entity, Section } from "./model";
import type { ReactNode } from "react";
import { Pager } from "../ui";
export function RecordsList({
  section,
  entity,
  search,
  setSearch,
  status,
  setStatus,
  meta,
  industry,
  setIndustry,
  options,
  own,
  clientChoices,
  accountFilter,
  setAccountFilter,
  accountType,
  setAccountType,
  currency,
  setCurrency,
  riskFilter,
  setRiskFilter,
  approvalFilter,
  setApprovalFilter,
  from,
  setFrom,
  to,
  setTo,
  countryFilter,
  setCountryFilter,
  navigate,
  setPage,
  table,
  rows,
  total,
  page,
  pages,
}: {
  section: Section;
  entity: Entity;
  search: string;
  setSearch: (v: string) => void;
  status: string;
  setStatus: (v: string) => void;
  meta: RecordData;
  industry: string;
  setIndustry: (v: string) => void;
  options: Record<string, string[]>;
  own: boolean;
  clientChoices: RecordData[];
  accountFilter: string;
  setAccountFilter: (v: string) => void;
  accountType: string;
  setAccountType: (v: string) => void;
  currency: string;
  setCurrency: (v: string) => void;
  riskFilter: string;
  setRiskFilter: (v: string) => void;
  approvalFilter: string;
  setApprovalFilter: (v: string) => void;
  from: string;
  setFrom: (v: string) => void;
  to: string;
  setTo: (v: string) => void;
  countryFilter: string;
  setCountryFilter: (v: string) => void;
  navigate: (s: Section) => void;
  setPage: (n: number) => void;
  table: (e: Entity, rows: RecordData[]) => ReactNode;
  rows: RecordData[];
  total: number;
  page: number;
  pages: number;
}) {
  return (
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
  );
}
