"use client";
import type { RecordData, Entity, Section } from "./model";
import type { FormEvent } from "react";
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
  return (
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
  );
}
