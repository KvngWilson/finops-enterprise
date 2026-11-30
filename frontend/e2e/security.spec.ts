import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const admin = process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@finops.example",
  password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
async function login(page: Page, mode = "session") {
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(admin);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByLabel("Authentication mode").selectOption(mode);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Identity & security" }),
  ).toBeVisible();
}
test.skip(
  !password,
  "Set BOOTSTRAP_ADMIN_PASSWORD in the shell to match deployment",
);
test("session authentication, refresh, permission-protected API and logout", async ({
  page,
  request,
}) => {
  await login(page);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Identity & security" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Identity & security" }).click();
  await page.getByRole("button", { name: "users", exact: true }).click();
  await expect(page.getByText("Create / invite user")).toBeVisible();
  expect((await request.get("/api/users")).status()).toBe(401);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect((await page.request.get("/api/v1/accounts")).status()).toBe(401);
});
test("JWT login survives refresh using rotated HttpOnly refresh cookie", async ({
  page,
}) => {
  await login(page, "jwt");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Identity & security" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
test("capture required screens", async ({ page }) => {
  await mkdir("screenshots", { recursive: true });
  const capture = async (name: string) => {
    await page.screenshot({
      path: "screenshots/" + name + ".png",
      fullPage: true,
    });
  };
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await capture("01-login");
  for (const [button, back, name] of [
    ["Forgot password", "Back to sign in", "02-forgot-password"],
    ["Accept invitation", "Back to sign in", "03-accept-invitation"],
    ["Reset password", "Back to sign in", "04-reset-password"],
  ]) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await capture(name);
    await page.getByRole("button", { name: back }).click();
  }
  await page.goto("/?authError=provider");
  await page.goto("/?authError=provider");

  await expect(
    page.getByRole("alert").filter({
      hasText: /external authentication failed/i,
    })
  ).toBeVisible();

  await capture("05-authentication-error");
  await capture("05-authentication-error");
  await login(page);
  await page.getByRole("button", { name: "Identity & security" }).click();
  await expect(page.getByText("Identity & access management")).toBeVisible();
  for (const [tab, name] of [
    ["profile", "06-profile"],
    ["security", "07-security-settings"],
    ["sessions", "08-active-sessions"],
    ["history", "09-login-history"],
    ["users", "10-user-management"],
    ["roles", "11-role-permission-matrix"],
    ["audit", "12-security-audit"],
  ]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await page.waitForLoadState("networkidle");
    await capture(name);
  }
  await page.getByRole("button", { name: "users", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await capture("13-create-user");
  const edit = page.getByRole("button", { name: "View / edit" }).first();
  await expect(edit).toBeVisible();
  await edit.click();
  await capture("14-user-details-edit");
});
