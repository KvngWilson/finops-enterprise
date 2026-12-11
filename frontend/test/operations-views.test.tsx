import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RecordDetail } from "../app/operations/RecordDetail";
import { PortalNavigation } from "../app/operations/PortalNavigation";

afterEach(cleanup);
const noop = () => {};
const permissions = (list: string[]) => (p: string) => list.includes(p);
const detail = {
  transactionId: "txn", referenceNumber: "TXN-1", status: "Pending",
  sourceAccountId: "source", destinationAccountId: "destination",
  sourceAccount: { accountNumber: "OWN-1", currency: "CAD" },
  destinationAccount: null, currency: "CAD", amountMinor: 1234,
  riskAssessmentId: "risk", approvalWorkflowId: "workflow", approvalStatus: "Approved",
};
const props = {
  detail, entity: "transactions" as const, detailTab: "overview",
  setDetailTab: noop, edit: noop, table: () => null, accountHistory: [],
  open: noop, navigate: noop, navigateRisk: noop, pathTo: noop,
  busy: false, process: noop, verifyExternal: noop,
};
describe("Operational view boundaries", () => {
  it("does not expose a customer's inaccessible account or staff actions", () => {
    render(<RecordDetail {...props} own can={permissions(["accounts.own.read"])} />);
    expect(screen.getByText("Restricted or unavailable")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Source account" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Destination account" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Process transfer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View approval workflow" })).toBeNull();
  });
  it("delegates permitted processing to the controller without enabling unapproved transactions", () => {
    const process = vi.fn();
    const can = permissions(["transactions.process"]);
    const { rerender } = render(<RecordDetail {...props} own={false} can={can} process={process} />);
    fireEvent.click(screen.getByRole("button", { name: "Process transfer" }));
    expect(process).toHaveBeenCalledOnce();
    rerender(<RecordDetail {...props} detail={{ ...detail, approvalStatus: "Pending" }} own={false} can={can} process={process} />);
    expect(screen.queryByRole("button", { name: "Process transfer" })).toBeNull();
  });
  it("exposes only permitted navigation and delegates section changes", () => {
    const navigate = vi.fn();
    render(<PortalNavigation own can={permissions(["accounts.own.read"])} analyticsSection={null}
      securityOpen={false} riskOpen={false} section="accounts" navigate={navigate}
      riskTab="" navigateRisk={noop} navigateSecurity={noop} securityTab=""
      navigateAnalytics={noop} logout={async () => {}} />);
    const accounts = screen.getByRole("button", { name: "Accounts" });
    expect(accounts.getAttribute("aria-current")).toBe("page");
    fireEvent.click(accounts);
    expect(navigate).toHaveBeenCalledWith("accounts");
    expect(screen.queryByRole("button", { name: "User Management" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Integration Management" })).toBeNull();
  });
});
