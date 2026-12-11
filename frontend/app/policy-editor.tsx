"use client";
import { useState } from "react";
import { Tabs, Status, Modal, Fields } from "./ui";
import { WorkspaceSummary } from "./workspace";
type Data = Record<string, any>;
export default function PolicyEditor({
  policy,
  editable,
  activate,
  busy,
  onSave,
  onActivate,
  versions,
}: {
  policy: Data;
  editable: boolean;
  activate: boolean;
  busy: boolean;
  onSave: (data: Data) => void;
  onActivate: () => void;
  versions: Data[];
}) {
  const [tab, setTab] = useState("general"),
    [draft, setDraft] = useState<Data>({
      name: policy.name,
      description: policy.description,
      currencies: policy.currencies,
      rules: policy.rules,
      thresholds: policy.thresholds,
    }),
    [confirm, setConfirm] = useState(false),
    [selected, setSelected] = useState<number | null>(null);
  const rule = selected === null ? null : draft.rules[selected];
  const changeRule = (field: string, value: unknown) => {
    setDraft({
      ...draft,
      rules: draft.rules.map((r: Data, i: number) =>
        i === selected ? { ...r, [field]: value } : r,
      ),
    });
  };
  return (
    <section className="panel">
      <h2>
        {policy.name} · v{policy.version} <Status value={policy.status} />
      </h2>
      <Tabs
        items={[
          { id: "general", label: "General" },
          { id: "rules", label: "Rules" },
          { id: "thresholds", label: "Thresholds" },
          ...(editable ? [{ id: "review", label: "Review draft" }] : []),
          { id: "history", label: "Version history" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "general" && (
        <div className="form">
          <label>
            Policy name
            <input
              disabled={!editable}
              value={draft.name || ""}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            Description
            <textarea
              disabled={!editable}
              value={draft.description || ""}
              onChange={(e) =>
                setDraft({ ...draft, description: e.target.value })
              }
            />
          </label>
          <fieldset>
            <legend>Currencies</legend>
            {["CAD", "USD"].map((c) => (
              <label key={c}>
                <input
                  type="checkbox"
                  disabled={!editable}
                  checked={draft.currencies.includes(c)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      currencies: e.target.checked
                        ? [...draft.currencies, c]
                        : draft.currencies.filter((x: string) => x !== c),
                    })
                  }
                />
                {c}
              </label>
            ))}
          </fieldset>
        </div>
      )}
      {tab === "rules" && (
        <>
          <p>
            Eight mandatory rules are retained. Edit draft descriptions, scoring
            points and supported thresholds.
          </p>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Condition</th>
                  <th>Points</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {draft.rules.map((r: Data, i: number) => (
                  <tr key={r.ruleId}>
                    <td>{r.ruleId}</td>
                    <td>{r.description}</td>
                    <td>{r.points}</td>
                    <td>
                      <button
                        className="secondary"
                        onClick={() => setSelected(i)}
                      >
                        {editable ? "Edit" : "View"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === "thresholds" && (
        <>
          <p>The risk policy requires fixed score bands.</p>
          <table>
            <thead>
              <tr>
                <th>Level</th>
                <th>Score range</th>
                <th>Approval</th>
              </tr>
            </thead>
            <tbody>
              {draft.thresholds.map((t: Data) => (
                <tr key={t.level}>
                  <td>
                    <Status value={t.level} />
                  </td>
                  <td>
                    {t.min}–{t.max}
                  </td>
                  <td>{t.approvalRequired ? "Required" : "Not required"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {tab === "review" && editable && <WorkspaceSummary title="Review policy draft">
        <Fields record={{name:draft.name, description:draft.description, currencies:draft.currencies.join(", "), configuredRules:draft.rules.length, riskBands:draft.thresholds.length}} keys={["name","description","currencies","configuredRules","riskBands"]}/>
        <p>Save the draft before activation. Required rule types and score bands are validated on the server.</p>
        <div className="tablewrap"><table><thead><tr><th>Rule</th><th>Description</th><th>Points</th></tr></thead><tbody>{draft.rules.map((r:Data)=><tr key={r.ruleId}><td>{r.ruleId}</td><td>{r.description}</td><td>{r.points}</td></tr>)}</tbody></table></div>
      </WorkspaceSummary>}
      {tab === "history" && (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Version</th>
                <th>Status</th>
                <th>Effective from</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.policyKey}>
                  <td>{v.version}</td>
                  <td>
                    <Status value={v.status} />
                  </td>
                  <td>{v.effectiveFrom || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editable && (
        <div className="actions">
          {tab !== "review" && <button type="button" className="secondary" onClick={()=>setTab("review")}>Review changes</button>}
          <button
            disabled={busy || !draft.name?.trim() || !draft.currencies.length}
            onClick={() => onSave(draft)}
          >
            Save draft
          </button>
        </div>
      )}
      {activate && (
        <button disabled={busy} onClick={() => setConfirm(true)}>
          Activate saved policy
        </button>
      )}
      {rule && (
        <Modal
          title={(editable ? "Edit" : "View") + " risk rule " + rule.ruleId}
          onClose={() => setSelected(null)}
        >
          <div className="form">
            <label>
              Description
              <textarea
                disabled={!editable}
                value={rule.description}
                onChange={(e) => changeRule("description", e.target.value)}
              />
            </label>
            <label>
              Points
              <input
                type="number"
                min={0}
                max={100}
                disabled={!editable}
                value={rule.points}
                onChange={(e) => changeRule("points", Number(e.target.value))}
              />
            </label>
            {["thresholdMajor", "thresholdMinor", "threshold"]
              .filter((k) => rule[k] !== undefined)
              .map((k) => (
                <label key={k}>
                  {k}
                  <input
                    type="number"
                    step="any"
                    min={0}
                    disabled={!editable}
                    value={rule[k]}
                    onChange={(e) => changeRule(k, Number(e.target.value))}
                  />
                </label>
              ))}
            <button onClick={() => setSelected(null)}>Done</button>
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal
          title="Activate policy version?"
          onClose={() => setConfirm(false)}
        >
          <p>
            Activation uses the saved server version. Save draft edits first.
            Existing historical assessments remain unchanged.
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setConfirm(false);
                onActivate();
              }}
            >
              Activate
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
