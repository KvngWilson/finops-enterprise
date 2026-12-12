import { afterEach, describe, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import {
  Filters,
  ReportingIntegrationWorkspace,
} from "../app/reporting-integrations";
import { ReportChart } from "../app/charts";
import type { Identity } from "../app/auth/client";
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
describe("Reporting and integration frontend", () => {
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
    const filters = screen.getByRole("form", { name: "Report filters" });
    expect(filters).toBe(screen.getByTestId("report-filters"));
    expect(screen.getByRole("combobox", { name: /^Currency$/ })).toBe(
      screen.getByTestId("report-filter-currency"),
    );
    fireEvent.change(screen.getByLabelText("Currency"), {
      target: { value: "USD" },
    });
    expect(change).toHaveBeenCalledWith({ currency: "USD" });
    fireEvent.click(screen.getByText("Apply filters"));
    expect(apply).toHaveBeenCalled();
  });
  it("applies and clears currency filters using the actual report query", async () => {
    const fetchReport = vi.fn(
      async (_url: RequestInfo | URL) =>
        new Response(
          JSON.stringify({
            data: { summary: {}, trend: {}, distribution: {}, rows: [] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchReport);
    render(
      <ReportingIntegrationWorkspace
        user={customer}
        section="report"
        screen="financial"
        onNavigate={vi.fn()}
      />,
    );
    await screen.findByRole("heading", {
      name: "Monthly transaction volume (count)",
    });
    const dropdown = screen.getByRole("combobox", { name: /^Currency$/ });
    fireEvent.change(dropdown, { target: { value: "CAD" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() =>
      expect(
        fetchReport.mock.calls.some(([url]) =>
          String(url).includes("/api/reports/financial?currency=CAD"),
        ),
      ).toBe(true),
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() =>
      expect(String(fetchReport.mock.calls.at(-1)?.[0])).toMatch(
        /\/api\/reports\/financial$/,
      ),
    );
    expect((dropdown as HTMLSelectElement).value).toBe("");
  });
  it("renders actual chart values and no-data state", () => {
    const { rerender } = render(
      <ReportChart title="Activity" values={{ "2026-01": 3 }} />,
    );
    screen.getByText("View chart values").click();
    expect(screen.getByRole("cell", { name: "3" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "2026-01" })).toBeTruthy();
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
      <ReportingIntegrationWorkspace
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
