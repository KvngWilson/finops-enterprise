import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Pager, Tabs, Fields, Status } from "../app/ui";
import PolicyEditor from "../app/policy-editor";
afterEach(cleanup);
describe("UI remediation primitives", () => {
  it("paginates without exposing out-of-range page buttons", () => {
    const change = vi.fn();
    render(<Pager page={7} pages={8} onChange={change} />);
    fireEvent.click(screen.getByRole("button", { name: "8" }));
    expect(change).toHaveBeenCalledWith(8);
    expect(screen.queryByRole("button", { name: "9" })).toBeNull();
  });
  it("labels selected views and reports status as text", () => {
    const change = vi.fn();
    render(
      <>
        <Tabs
          items={[
            { id: "a", label: "Overview" },
            { id: "b", label: "History" },
          ]}
          value="a"
          onChange={change}
        />
        <Status value="InReview" />
        <Fields record={{ policyVersion: 2 }} keys={["policyVersion"]} />
      </>,
    );
    expect(
      screen
        .getByRole("button", { name: "Overview" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    expect(change).toHaveBeenCalledWith("b");
    expect(screen.getByText("InReview")).toBeTruthy();
    expect(screen.getByText("Policy version", { exact: false })).toBeTruthy();
  });
  it("requires explicit policy activation confirmation", () => {
    const activate = vi.fn();
    render(
      <PolicyEditor
        policy={{
          name: "Test",
          version: 1,
          status: "Draft",
          currencies: ["CAD"],
          rules: [],
          thresholds: [],
        }}
        versions={[]}
        editable={false}
        activate
        busy={false}
        onSave={vi.fn()}
        onActivate={activate}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Activate saved policy" }),
    );
    expect(activate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Activate$/ }));
    expect(activate).toHaveBeenCalledOnce();
  });
});
