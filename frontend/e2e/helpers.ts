import { expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
export const admin = process.env.E2E_ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@finops.example";
export function adminPassword(): string {
  const password = process.env.E2E_ADMIN_PASSWORD ?? process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!password?.trim()) throw Error("Configure E2E_ADMIN_PASSWORD for an isolated test deployment");
  return password;
}
export async function login(page: Page, email = admin, password = adminPassword(), mode = "session") {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Authentication mode").selectOption(mode);
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === `/api/auth/${mode}/login` && r.request().method() === "POST", { timeout: 15000 }),
    page.getByRole("button", { name: "Sign in", exact: true }).click({ timeout: 15000 }),
  ]);
  if (response.status() === 202) throw Error("Use a disposable non-enrolled test administrator for these UI workflows; MFA has a separate integration suite.");
  if (response.status() === 429) {
    const body = await response.json().catch(() => ({}));
    throw Error(`Browser authentication throttled: ${body.error?.code ?? "HTTP_429"}; retry-after=${response.headers()["retry-after"] ?? "unknown"}s; remaining=${response.headers()["ratelimit-remaining"] ?? "unknown"}`);
  }
  expect(response.status(), "Browser authentication").toBe(200);
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
}
export async function capture(page: Page, name: string) {
  if (process.env.CAPTURE_SCREENSHOTS !== "1") return;
  await mkdir("screenshots", { recursive: true });
  await page.screenshot({ path: `screenshots/${name}.png`, fullPage: true, animations: "disabled", caret: "hide", timeout: 15000 });
}
