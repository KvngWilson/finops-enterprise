import { writeFile } from "node:fs/promises";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const date = "2026-09-01T12:00:00.000Z";
const industries = [
  "Manufacturing",
  "Construction",
  "Transportation",
  "Technology",
  "Financial Services",
  "Retail",
  "Wholesale Distribution",
];
const names = [
  "Maple Ridge Manufacturing",
  "Aurora Construction Group",
  "Northern Route Logistics",
  "Cedar Cloud Technologies",
  "Harbour Financial Partners",
  "Pinecrest Retail Group",
  "Summit Wholesale Supply",
  "Demo Technology Group",
  "Demo Inactive Company",
  "Demo Suspended Company",
];
const clients = names.map((companyName, i) => ({
  clientId: id(i + 1),
  companyName,
  registrationNumber: `DEMO-REG-${String(i + 1).padStart(5, "0")}`,
  industry: industries[i % 7],
  country: i % 3 ? "Canada" : "United States",
  contactEmail: `operations${i + 1}@example.com`,
  contactPhone: `+1 555 010 ${String(i).padStart(4, "0")}`,
  status: i === 8 ? "Inactive" : i === 9 ? "Suspended" : "Active",
  createdAt: date,
  updatedAt: date,
}));
const accounts = Array.from({ length: 20 }, (_, i) => ({
  accountId: id(100 + i),
  clientId: id(Math.floor(i / 2) + 1),
  accountNumber: `SIM-DEMO-${String(i + 1).padStart(8, "0")}`,
  accountType: ["Operating", "Savings", "Investment"][i % 3],
  currency: i % 2 ? "USD" : "CAD",
  balanceMinor: 1250075 * (i + 1),
  status: i === 18 ? "Frozen" : i === 19 ? "Closed" : "Active",
  createdAt: date,
}));
const transactions = Array.from({ length: 50 }, (_, i) => ({
  transactionId: id(200 + i),
  referenceNumber: `TXN-2026-${String(i + 1).padStart(6, "0")}`,
  sourceAccountId: id(100 + (i % 20)),
  destinationAccountId: id(100 + ((i + 2) % 20)),
  amountMinor: i === 0 ? 125000000 : 5000 + i * 3750,
  currency: i % 2 ? "USD" : "CAD",
  transactionType: "Transfer",
  status: ["Pending", "Completed", "Rejected"][i % 3],
  description: `Simulated supplier payment ${i + 1}`,
  createdAt: new Date(Date.UTC(2026, 8, 2 + i, 12, i)).toISOString(),
}));
for (const [name, rows] of Object.entries({ clients, accounts, transactions }))
  await writeFile(
    new URL(`../backend/data/${name}.json`, import.meta.url),
    JSON.stringify(rows, null, 2) + "\n",
  );
