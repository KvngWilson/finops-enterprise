export type RecordData = Record<string, any>;
export type Entity = "clients" | "accounts" | "transactions";
export type Section = Entity | "dashboard";
export function cents(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw Error("Enter a nonnegative amount with at most two decimal places");
  const [w, f = ""] = s.split(".");
  const n = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("Amount too large");
  return Number(n);
}
export function cash(n: number, c: string) {
  if (!Number.isSafeInteger(n)) return "Unavailable";
  const v = BigInt(n),
    abs = v < 0n ? -v : v;
  return `${c} ${v < 0n ? "-" : ""}${(abs / 100n).toLocaleString("en-CA")}.${(abs % 100n).toString().padStart(2, "0")}`;
}
export const labels: Record<string, string> = {
  companyName: "Company",
  registrationNumber: "Registration",
  industry: "Industry",
  country: "Country",
  contactEmail: "Email",
  contactPhone: "Phone",
  legalAddress: "Legal address",
  website: "Website",
  contactName: "Contact name",
  nickname: "Account nickname",
  accountType: "Account type",
  clientId: "Client ID",
  currency: "Currency",
  balanceMinor: "Balance",
  sourceAccountId: "Source account",
  destinationAccountId: "Destination account",
  amountMinor: "Amount",
  description: "Description",
  referenceNumber: "Reference",
  sourceAccountNumber: "From account",
  destinationAccountNumber: "To account",
  clientName: "Client",
  riskLevel: "Risk level",
  approvalStatus: "Approval",
  accountNumber: "Account",
  status: "Status",
  createdAt: "Created",
  processedAt: "Processed",
  rejectionReason: "Rejection reason",
};
export const columns: Record<Entity, string[]> = {
  clients: [
    "companyName",
    "registrationNumber",
    "industry",
    "country",
    "status",
  ],
  accounts: [
    "accountNumber",
    "clientName",
    "accountType",
    "currency",
    "balanceMinor",
    "status",
  ],
  transactions: [
    "referenceNumber",
    "createdAt",
    "sourceAccountNumber",
    "destinationAccountNumber",
    "amountMinor",
    "currency",
    "status",
    "riskLevel",
    "approvalStatus",
  ],
};
export const keys: Record<Entity, string> = {
  clients: "clientId",
  accounts: "accountId",
  transactions: "transactionId",
};

/** Shared display projection for list rows and previews; the server still
 * enforces resource ownership and response visibility. */
export function visibleColumns(entity: Entity, own: boolean): string[] {
  return columns[entity].filter(key => !own || ![
    "clientName", "sourceAccountNumber", "destinationAccountNumber",
  ].includes(key));
}
