import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

test("application source stays independent of retired identifier infrastructure", async () => {
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  const retired = /\b(?:integrationActors|updatedByUuid|transactionUuid|actorRef|transactionRef|publicLog|integration-refs|migrate-identity|retire-integration-actors|identity-v2|identity-plan|retire-actors)\b/;
  const violations = [];
  for (const file of await readdir(root, { recursive: true })) {
    if (!/\.[cm]?js$/.test(file)) continue;
    if (retired.test(file) || retired.test(await readFile(join(root, file), "utf8")))
      violations.push(file);
  }
  assert.deepEqual(violations, []);
});
