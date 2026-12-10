import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const password = process.env.E2E_ADMIN_PASSWORD ?? process.env.BOOTSTRAP_ADMIN_PASSWORD;
const email = process.env.E2E_ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@finops.example";
test("UI remediation: core screens, navigation and responsive screenshots", async ({ page }) => {
    test.setTimeout(120000);
    if (!password) throw Error("Set current credentials for a disposable administrator without enrolled MFA, or use an MFA-aware test fixture.");
    await mkdir("screenshots", { recursive: true });
    await page.goto("/");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    for (const [name, path, heading] of [["Dashboard", "/", "Recent transactions"], ["Clients", "/clients", "Clients"], ["Accounts", "/accounts", "Accounts"], ["Transactions", "/transactions", "Transactions"], ["Risk Management", "/risk/assessments", "Risk Assessments"], ["Risk Policies", "/risk/policies", "Risk Policy Directory"], ["Approval Management", "/approvals/queue", "Approval Queue and History"], ["User Management", "/users", "Identity & access management"], ["RBAC", "/rbac", "Identity & access management"]]) {
        await page.getByRole("button", { name, exact: true }).click();
        await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
        await expect.poll(() => new URL(page.url()).pathname).toBe(path);
        await page.screenshot({ path: `screenshots/ui-${name.toLowerCase().replaceAll(" ", "-")}.png`, fullPage: true, animations: "disabled" });
    }
    await page.goto("/clients/new"); await expect(page.getByRole("heading", { name: "Register corporate client" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Register client" })).toBeVisible();
    await page.screenshot({ path: "screenshots/ui-client-registration-mobile.png", fullPage: true, animations: "disabled" });
});
