/** Wire contracts for the operational API. Dynamic report and form fields stay
 * at their presentation boundary; the server remains authoritative. */
export type Currency = "CAD" | "USD";
export type ClientStatus = "Active" | "Inactive" | "Suspended";
export type AccountStatus = "Active" | "Frozen" | "Closed";
export type AccountType = "Operating" | "Savings" | "Investment";
export type TransactionStatus = "Pending" | "Processing" | "Completed" | "Rejected";
export type RiskLevel = "Low" | "Medium" | "High" | "Critical";
export type ApprovalStatus = "Pending" | "InReview" | "Approved" | "Rejected" | "Escalated" | "NotRequired" | "LegacyProtected";

export interface ClientCreate {
  companyName: string;
  registrationNumber: string;
  industry: string;
  country: string;
  contactEmail: string;
  contactPhone: string;
  legalAddress?: string;
  website?: string;
  contactName?: string;
}
export type ClientUpdate = Omit<ClientCreate, "registrationNumber"> & { status: ClientStatus };
export interface ClientRecord extends ClientCreate {
  clientId: string;
  status: ClientStatus;
  createdAt: string;
  updatedAt: string;
  accounts?: AccountRecord[];
}
export interface AccountCreate {
  clientId: string;
  accountType: AccountType;
  currency: Currency;
  balanceMinor: number;
}
export interface AccountRecord extends AccountCreate {
  accountId: string;
  accountNumber: string;
  nickname?: string;
  status: AccountStatus;
  createdAt: string;
  clientName?: string;
  client?: ClientRecord | null;
}
export interface TransferCreate {
  sourceAccountId: string;
  destinationAccountId: string;
  currency: Currency;
  amountMinor: number;
  description: string;
}
export interface TransactionRecord extends TransferCreate {
  transactionId: string;
  referenceNumber: string;
  transactionType: "Transfer";
  status: TransactionStatus;
  createdAt: string;
  updatedAt?: string;
  processedAt?: string | null;
  rejectionReason?: string | null;
  rejectionCode?: string | null;
  riskAssessmentId?: string | null;
  riskScore?: number | null;
  riskLevel?: RiskLevel | null;
  approvalWorkflowId?: string | null;
  approvalStatus?: ApprovalStatus | null;
  approvalRequired?: boolean;
  externalTransactionId?: string | null;
  externalStatus?: string | null;
  sourceAccountNumber?: string;
  destinationAccountNumber?: string;
  sourceAccount?: AccountRecord | null;
  destinationAccount?: AccountRecord | null;
}
export interface RecordByEntity {
  clients: ClientRecord;
  accounts: AccountRecord;
  transactions: TransactionRecord;
}
export type OperationRecord = RecordByEntity[keyof RecordByEntity];
export interface Metadata {
  industries: string[];
  countries: string[];
  clientStatuses: ClientStatus[];
  accountTypes: AccountType[];
  accountStatuses: AccountStatus[];
  currencies: Currency[];
  transactionStatuses: TransactionStatus[];
  transactionTypes: "Transfer"[];
}
export interface DashboardSummary {
  totalClients: number;
  activeClients: number;
  totalAccounts: number;
  activeAccounts: number;
  totalTransactions: number;
  pendingTransactions: number;
  completedTransactions: number;
  rejectedTransactions: number;
  statusCounts: Record<string, number>;
  completedVolumeByCurrency: Partial<Record<Currency, number>>;
  recentTransactions: TransactionRecord[];
}
export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export interface DataResponse<T> { data: T }
export interface PageResponse<T> { data: T[]; pagination: Pagination }
export type OperationCommand =
  | { entity: "clients"; method: "POST"; body: ClientCreate }
  | { entity: "clients"; method: "PATCH"; id: string; body: ClientUpdate }
  | { entity: "accounts"; method: "POST"; body: AccountCreate }
  | { entity: "accounts"; method: "PATCH"; id: string; body: { nickname: string } }
  | { entity: "transactions"; method: "POST"; body: TransferCreate };
