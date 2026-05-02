import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const commands = [
  ["node", ["scripts/check-qa-fixtures.mjs"]],
  ["node", ["scripts/check-dev-auth-production.mjs"]],
  ["node", ["scripts/check-localhost-urls.mjs"]],
  ["node", ["scripts/check-client-secrets.mjs"]],
  ["node", ["scripts/check-dependency-safety.mjs"]],
  ["node", ["scripts/check-mass-assignment.mjs"]],
  ["node", ["scripts/check-race-safety.mjs"]],
  ["node", ["scripts/check-idor-rules.mjs"]],
  ["node", ["scripts/test-auto-apply-engine.mjs"]]
];
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const playwrightInstalled = existsSync(join(root, "node_modules", "@playwright", "test"));
const playwrightDeclared = Boolean(packageJson.devDependencies?.["@playwright/test"] || packageJson.dependencies?.["@playwright/test"]);
let failed = false;

for (const [command, args] of commands) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) failed = true;
}

if (!playwrightInstalled || !playwrightDeclared) {
  console.warn("Playwright E2E not run: official @playwright/test is not installed in package.json/node_modules.");
  console.warn("Install only after approval: pnpm add -D @playwright/test");
}

if (failed) process.exit(1);

console.log("QA static preflight passed.");
