import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const cli = new URL("../node_modules/@playwright/test/cli.js", import.meta.url);
const { status, error } = spawnSync(
  process.execPath,
  [fileURLToPath(cli), "test", ...process.argv.slice(2)],
  { env: { ...process.env, CAPTURE_SCREENSHOTS: "1" }, stdio: "inherit" },
);
if (error) throw error;
process.exitCode = status ?? 1;
