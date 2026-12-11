import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { release } from "node:os";
const envFile = resolve(__dirname, "../.env");
if (existsSync(envFile)) loadEnvFile(envFile);
const isWSL = process.platform === "linux" && /microsoft|wsl/i.test(release());
export default defineConfig({
  testDir: "./e2e",
  timeout: 120000,
  expect: { timeout: 10000 },
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL || process.env.PUBLIC_ORIGIN || "http://localhost:3128",
    browserName: "chromium",
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 15000,
    navigationTimeout: 30000,
    launchOptions: { args: isWSL ? ["--disable-gpu"] : [] },
    trace: "retain-on-failure",
  },
});
