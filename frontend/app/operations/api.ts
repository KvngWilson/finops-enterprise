import { requestJson } from "../auth/client";
import { cents, type Entity, type RecordData } from "./model";
import type {
  DashboardSummary, Metadata, RecordByEntity, OperationRecord, OperationCommand,
  DataResponse, PageResponse, TransactionRecord,
} from "./contracts";

const api = "/api/v1";
const recordPath = (entity: Entity, id: string) => `/${entity}/${encodeURIComponent(id)}`;
export const getMetadata = (signal?: AbortSignal) =>
  requestJson<DataResponse<Metadata>>(api + "/metadata", { signal });
export const getDashboard = (signal?: AbortSignal) =>
  requestJson<DataResponse<DashboardSummary>>(api + "/dashboard/summary", { signal });
export function listRecords<E extends Entity>(entity: E, params: URLSearchParams, signal?: AbortSignal) {
  return requestJson<PageResponse<RecordByEntity[E]>>(api + `/${entity}?${params}`, { signal });
}
export function getRecord<E extends Entity>(entity: E, id: string, signal?: AbortSignal) {
  return requestJson<DataResponse<RecordByEntity[E]>>(api + recordPath(entity, id), { signal });
}
export function recordId(entity: Entity, record: object): string {
  const key = entity === "clients" ? "clientId" : entity === "accounts" ? "accountId" : "transactionId";
  const id = key in record ? (record as Record<string, unknown>)[key] : undefined;
  if (typeof id !== "string" || !id) throw new Error("Invalid record identifier");
  return id;
}
/** Convert the shared form draft to an explicit endpoint payload. Never send
 * nested detail objects, balances from other fields, or UI-only properties. */
export function operationCommand(entity: Entity, mode: "list" | "detail" | "create" | "edit", draft: RecordData, id?: string): OperationCommand {
  if (entity === "clients") {
    const body = {
      companyName: draft.companyName, industry: draft.industry,
      country: draft.country, contactEmail: draft.contactEmail, contactPhone: draft.contactPhone,
      ...Object.fromEntries(["legalAddress", "website", "contactName"].filter(k => draft[k] !== undefined).map(k => [k, draft[k]])),
    };
    if (mode === "edit") {
      if (!id) throw new Error("Client identifier is required for editing");
      return { entity, method: "PATCH", id, body: { ...body, status: draft.status } };
    }
    return { entity, method: "POST", body: { ...body, registrationNumber: draft.registrationNumber } };
  }
  if (entity === "accounts" && mode === "edit") {
    if (!id) throw new Error("Account identifier is required for editing");
    return { entity, method: "PATCH", id, body: { nickname: String(draft.nickname ?? "") } };
  }
  if (entity === "accounts") return {
    entity, method: "POST", body: {
      clientId: draft.clientId, accountType: draft.accountType, currency: draft.currency,
      balanceMinor: cents(String(draft.balanceMinor ?? "")),
    },
  };
  return { entity, method: "POST", body: {
    sourceAccountId: draft.sourceAccountId, destinationAccountId: draft.destinationAccountId,
    currency: draft.currency, amountMinor: cents(String(draft.amountMinor ?? "")),
    description: draft.description,
  } };
}
export function saveRecord(command: OperationCommand, idempotencyKey?: string) {
  const path = command.method === "PATCH" ? recordPath(command.entity, command.id) : `/${command.entity}`;
  const headers: Record<string, string> = {};
  if (command.entity === "transactions" && idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return requestJson<DataResponse<OperationRecord>>(api + path, {
    method: command.method, headers, body: JSON.stringify(command.body),
  });
}
export const processTransaction = (id: string) =>
  requestJson<DataResponse<TransactionRecord>>(api + recordPath("transactions", id) + "/process", { method: "POST" });
export const verifyTransaction = (id: string) =>
  requestJson<DataResponse<{ status: string }>>("/api/integrations/verify-status/" + encodeURIComponent(id), { method: "POST" });
