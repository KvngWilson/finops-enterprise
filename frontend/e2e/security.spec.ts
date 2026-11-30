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
  test.setTimeout(120_000);
  await mkdir("screenshots", { recursive: true });
  const capture = async (name: string) => {
    await page.screenshot({
      path: `screenshots/${name}.png`,
      fullPage: true,
      animations: "disabled",
      caret: "hide",
      timeout: 10000,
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
    await expect(page.getByRole("button", { name: back, exact: true })).toBeVisible();
    await capture(name);
    await page.getByRole("button", { name: back, exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  }
  await page.goto("/?authError=provider");
  await expect(
    page.getByRole("alert").filter({
      hasText: /external authentication failed/i,
    }),
  ).toBeVisible();
  await capture("05-authentication-error");
  await login(page);
  await page.getByRole("button", { name: "Identity & security" }).click();
  await expect(page.getByText("Identity & access management")).toBeVisible();
  const workspace = page
    .getByRole("heading", {
      name: "Identity & access management",
      exact: true,
    })
    .locator("..");
  const screens = [
    {
      tab: "profile",
      name: "06-profile",
      ready: workspace.getByRole("button", {
        name: "Save profile",
        exact: true,
      }),
    },
    {
      tab: "security",
      name: "07-security-settings",
      ready: workspace.getByRole("heading", {
        name: "Linked providers",
        exact: true,
      }),
    },
    {
      tab: "sessions",
      name: "08-active-sessions",
      endpoint: "/api/auth/sessions",
      ready: workspace.getByRole("cell", {
        name: "Current",
        exact: true,
      }),
    },
    {
      tab: "history",
      name: "09-login-history",
      endpoint: "/api/auth/history",
      ready: workspace.locator("tbody tr").first(),
    },
    {
      tab: "users",
      name: "10-user-management",
      endpoint: "/api/users",
      ready: workspace.getByRole("cell", {
        name: admin,
        exact: true,
      }),
    },
    {
      tab: "roles",
      name: "11-role-permission-matrix",
      endpoint: "/api/permissions",
      ready: workspace.getByRole("cell", {
        name: "users.read",
        exact: true,
      }),
    },
    {
      tab: "audit",
      name: "12-security-audit",
      endpoint: "/api/security/audit",
      ready: workspace.locator("tbody tr").first(),
    },
  ];
  // Capture each security tab once, waiting for its own data and UI.
  for (const screen of screens) {
    await test.step(`Capture ${screen.name}`, async () => {
      const button = workspace.getByRole("button", {
        name: screen.tab,
        exact: true,
      });
      if (screen.endpoint) {
        const [response] = await Promise.all([
          page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname === screen.endpoint &&
              response.request().method() === "GET",
            { timeout: 10_000 },
          ),
          button.click(),
        ]);
        expect(
          response.ok(),
          `${screen.endpoint} returned ${response.status()}`,
        ).toBeTruthy();
      } else {
        await button.click();
      }
      await expect(screen.ready).toBeVisible({ timeout: 10_000 });
      await capture(screen.name);
    });
  }
  // Capture user creation and editing once, after all seven tabs.
  await test.step("Capture user creation and editing screens", async () => {
    await workspace
      .getByRole("button", {
        name: "users",
        exact: true,
      })
      .click();
    await expect(
      workspace.getByRole("heading", {
        name: "Create / invite user",
        exact: true,
      }),
    ).toBeVisible();
    const adminRow = workspace
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", {
          name: admin,
          exact: true,
        }),
      });
    await expect(
      adminRow,
      `Expected exactly one user with email ${admin}`,
    ).toHaveCount(1, {
      timeout: 10000,
    });
    await expect(adminRow).toBeVisible();
    await capture("13-create-user");
    const editButton = adminRow.getByRole("button", {
      name: "View / edit",
      exact: true,
    });
    await expect(editButton).toBeVisible();
    await expect(editButton).toBeEnabled();
    await editButton.click();
    await expect(
      workspace.getByRole("heading", {
        name: "Edit user",
        exact: true,
      }),
    ).toBeVisible({
      timeout: 10000,
    });
    await capture("14-user-details-edit");
  });
});
