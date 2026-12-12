"use client";
import type { RecordData, Entity, Section } from "./model";
import { useState, useRef, type FormEvent } from "react";
import { Steps, WorkspaceSummary } from "../workspace";
import { labels, cash } from "./model";
export function EntityForm({
  submit,
  mode,
  entity,
  formKeys,
  transferErrors,
  form,
  transferAccounts,
  setForm,
  source,
  destination,
  clientChoices,
  options,
  navigate,
  section,
  busy,
}: {
  submit: (e: FormEvent) => void;
  mode: "create" | "edit";
  entity: Entity;
  formKeys: string[];
  transferErrors: Record<string, string>;
  form: RecordData;
  transferAccounts: RecordData[];
  setForm: (v: RecordData) => void;
  source?: RecordData;
  destination?: RecordData;
  clientChoices: RecordData[];
  options: Record<string, string[]>;
  navigate: (s: Section) => void;
  section: Section;
  busy: boolean;
}) {
  const [step,setStep] = useState(0);
  const fields = useRef<HTMLDivElement>(null);
  const guided = mode === "create";
  const groups = entity === "clients" ? [
    {label:"Basic information",keys:["companyName","registrationNumber"]},
    {label:"Business details",keys:["industry","country","legalAddress","website"] .filter(k=>formKeys.includes(k))},
    {label:"Contacts",keys:["contactEmail","contactPhone","contactName"].filter(k=>formKeys.includes(k))},
    {label:"Review & create",keys:[]},
  ] : entity === "accounts" ? [
    {label:"Client & account setup",keys:["clientId","accountType"]},
    {label:"Account details",keys:["currency","balanceMinor"]},
    {label:"Review & create",keys:[]},
  ] : [
    {label:"Transaction details",keys:formKeys},
    {label:"Risk & approval",keys:[]},
    {label:"Review & submit",keys:[]},
  ];
  const current = guided ? Math.min(step,groups.length-1) : 0;
  const review = guided && current === groups.length-1;
  const visibleKeys = guided ? groups[current].keys : formKeys;
  function next() {
    const controls = fields.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input,select,textarea");
    for (const control of Array.from(controls || [])) if (!control.reportValidity()) return;
    if (entity === "transactions" && Object.keys(transferErrors).length) return;
    setStep(s => Math.min(s+1,groups.length-1));
  }
  return (
    <form className="panel form ui-entity-form" onSubmit={e=>{e.preventDefault(); if(guided && !review) next(); else submit(e);}}>
      <h2>
        {mode === "edit" ? "Edit" : "Register"}{" "}
        {entity === "clients"
          ? "corporate client"
          : entity === "accounts"
            ? "financial account"
            : "financial transfer"}
      </h2>
      {guided && <Steps labels={groups.map(g=>g.label)} current={current}/>}
      {guided && <h3>{groups[current].label}</h3>}
      {entity === "transactions" && guided && current === 1 && <div className="ux-form-summary"><WorkspaceSummary title="Assessment and approval"><p>The server calculates risk from current account and policy data at submission. Any required approval stages are assigned by the server.</p><p>No risk score or processing eligibility is available before submission. Authorized staff can attach plain-text supporting evidence after transaction creation.</p></WorkspaceSummary></div>}
      <div ref={fields} className="ux-form-fields">
      {visibleKeys.map((k) => (
        <label key={k}>
          {labels[k] || k}
          {entity === "transactions" &&
          ["sourceAccountId", "destinationAccountId"].includes(k) ? (
            <>
              <input
                aria-label={labels[k] || k}
                required
                aria-invalid={!!transferErrors[k]}
                aria-describedby={`field-help-${k}${transferErrors[k] ? ` field-error-${k}` : ""}`}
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
              <small id={`field-help-${k}`}>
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
                aria-label={labels[k] || k}
                required
                maxLength={250}
                aria-describedby={`field-help-${k}`}
                rows={3}
                value={form[k] ?? ""}
                onChange={(e) =>
                  setForm({ ...form, [k]: e.target.value })
                }
              />
              <small id={`field-help-${k}`}>{String(form[k] ?? "").length}/250</small>
            </>
          ) : k === "clientId" && clientChoices.length > 0 ? (
            <>
              <input
                aria-label={labels[k] || k}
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
              aria-label={labels[k] || k}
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
              aria-label={labels[k] || k}
              required={! ["legalAddress","website","contactName","nickname"].includes(k)}
              type={k === "contactEmail" ? "email" : "text"}
              aria-invalid={!!transferErrors[k]}
              aria-describedby={transferErrors[k] ? `field-error-${k}` : undefined}
              inputMode={k.endsWith("Minor") ? "decimal" : undefined}
              value={form[k] ?? ""}
              onChange={(e) =>
                setForm({ ...form, [k]: e.target.value })
              }
            />
          )}
          {transferErrors[k] && (
            <small id={`field-error-${k}`} role="alert" className="field-error">
              {transferErrors[k]}
            </small>
          )}
        </label>
      ))}
      </div>
      {guided && <div className="ux-form-summary"><WorkspaceSummary title={review?"Review submitted information":"Draft summary"}><dl>{formKeys.filter(k=>review || form[k]).map(k=><div key={k}><dt>{labels[k] || k}</dt><dd>{k === "clientId" ? (clientChoices.find(c=>c.clientId===form[k])?.companyName || String(form[k] ?? "—")) : k === "balanceMinor" ? `${String(form.currency || "")} ${String(form[k] ?? "—")}` : String(form[k] ?? "—")}</dd></div>)}</dl></WorkspaceSummary></div>}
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
        {guided && current > 0 && <button type="button" className="secondary" disabled={busy} onClick={()=>setStep(s=>s-1)}>Back</button>}
        {guided && !review ? <button type="button" disabled={busy || (entity === "transactions" && Object.keys(transferErrors).length > 0)} onClick={next}>Next: {groups[current+1].label}</button> : <button
          disabled={busy || Object.keys(transferErrors).length > 0}
        >
          {busy
            ? "Saving…"
            : mode === "edit"
              ? "Save changes"
              : entity === "transactions"
                ? "Create transfer"
                : "Register " + entity.slice(0, -1)}
        </button>}
      </div>
    </form>
  );
}
