import { test, expect } from "@playwright/test";
import { login, capture } from "./helpers";
test("Operations: core screens, navigation and responsive layout", async ({ page }) => {
    test.setTimeout(120000);
    await login(page);
    for (const [name, path, heading] of [["Dashboard", "/", "Recent transactions"], ["Clients", "/clients", "Clients"], ["Accounts", "/accounts", "Accounts"], ["Transactions", "/transactions", "Transactions"], ["Risk Management", "/risk/assessments", "Risk Assessments"], ["Risk Policies", "/risk/policies", "Risk Policy Directory"], ["Approval Management", "/approvals/queue", "Approval Queue and History"], ["User Management", "/users", "Identity & access management"], ["RBAC", "/rbac", "Identity & access management"]]) {
        await page.getByRole("button", { name, exact: true }).click();
        await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
        await expect.poll(() => new URL(page.url()).pathname).toBe(path);
        await capture(page, `operations-${name.toLowerCase().replaceAll(" ", "-")}`);
    }
    await page.goto("/clients/new"); await expect(page.getByRole("heading", { name: "Register corporate client" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Next: Business details" })).toBeVisible();
    await capture(page, "operations-client-registration-mobile");
});
