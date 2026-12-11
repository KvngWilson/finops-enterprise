"use client";
import { Status } from "../ui";
import {
  cash,
  columns,
  keys,
  labels,
  type Entity,
  type RecordData,
} from "./model";
export function value(row: RecordData, k: string) {
  const v = row[k];
  if (v === null || v === undefined) return "—";
  if (k.endsWith("Minor")) return cash(v, row.currency);
  if (["status", "riskLevel", "approvalStatus", "externalStatus"].includes(k))
    return <Status value={v} />;
  if (k.endsWith("At"))
    return String(v).replace("T", " ").slice(0, 19) + " UTC";
  return String(v);
}
export function RecordsTable({
  entity: e,
  data,
  own,
  busy,
  onOpen,
}: {
  entity: Entity;
  data: RecordData[];
  own: boolean;
  busy: boolean;
  onOpen: (entity: Entity, id: string) => void;
}) {
  const visible = columns[e].filter(
    (k) =>
      !(
        own &&
        [
          "clientName",
          "sourceAccountNumber",
          "destinationAccountNumber",
        ].includes(k)
      ),
  );
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {visible.map((k) => (
              <th key={k}>{labels[k] || k}</th>
            ))}
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {data.map((r) => (
            <tr key={r[keys[e]]}>
              {visible.map((k) => (
                <td key={k}>{value(r, k)}</td>
              ))}
              <td>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => onOpen(e, r[keys[e]])}
                >
                  View
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!data.length && <p className="empty">No records found.</p>}
    </div>
  );
}
