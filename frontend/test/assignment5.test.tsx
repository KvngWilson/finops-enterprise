import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Filters, ReportChart, Assignment5Workspace } from "../app/assignment5";
import type { Identity } from "../app/security";
const customer: Identity = {
  id: "customer",
  email: "test@example.com",
  firstName: "Test",
  lastName: "Customer",
  roles: ["Customer"],
  permissions: [
    "reports.overview",
    "reports.financial",
    "reports.transactions",
  ],
  linkedProviders: ["local"],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("Assignment 5 frontend", () => {
  it("limits visible filters by report and customer role", () => {
    const change = vi.fn(),
      apply = vi.fn();
    render(
      <Filters
        type="financial"
        values={{ currency: "CAD" }}
        onChange={change}
        onApply={apply}
        own
      />,
    );
    expect(screen.queryByLabelText("Client Id")).toBeNull();
    expect(screen.queryByLabelText("Risk Level")).toBeNull();
    fireEvent.change(screen.getByLabelText("Currency"), {
      target: { value: "USD" },
    });
    expect(change).toHaveBeenCalledWith({ currency: "USD" });
    fireEvent.click(screen.getByText("Apply filters"));
    expect(apply).toHaveBeenCalled();
  });
  it("renders actual chart values and no-data state", () => {
    const { rerender } = render(
      <ReportChart title="Activity" values={{ "2026-01": 3 }} />,
    );
    expect(screen.getByText("3")).toBeTruthy();
    rerender(<ReportChart title="Activity" values={{}} />);
    expect(screen.getByText("No matching data.")).toBeTruthy();
  });
  it("shows permitted overview reports only", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: { financial: { total: 2 }, transactions: { total: 2 } },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    render(
      <Assignment5Workspace
        user={customer}
        section="report"
        screen="overview"
        onNavigate={vi.fn()}
      />,
    );
    expect(await screen.findAllByText("Financial Report")).toHaveLength(2);
    expect(screen.queryByText("Risk Report")).toBeNull();
  });
});
