import { defineConfig } from "@playwright/test";

// No credentials, database or production backend are used by these tests.
// The fixture server is local-only and all API requests are intercepted in the tests.
export default defineConfig({
  testDir: "./visual",
  outputDir: "./test-results/visual",
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3211",
    browserName: "chromium",
    locale: "en-CA",
    timezoneId: "UTC",
    colorScheme: "light",
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    launchOptions: process.env.VISUAL_CHROMIUM_EXECUTABLE ? { executablePath: process.env.VISUAL_CHROMIUM_EXECUTABLE } : {},
  },
  projects: [
    { name: "desktop", use: { viewport: {width:1440,height:1000} } },
    { name: "mobile", use: { viewport: {width:390,height:844} } },
  ],
  webServer: {
    command: "node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3211 --webpack",
    url: "http://127.0.0.1:3211",
    reuseExistingServer: false,
    timeout: 120_000,
    env: { NEXT_TELEMETRY_DISABLED: "1" },
  },
  expect: { toHaveScreenshot: { animations:"disabled", caret:"hide", maxDiffPixelRatio:0.005 } },
});
