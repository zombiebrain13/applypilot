import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const runtimeDirs = ["app", "components", "lib"];
const allowedFiles = new Set([
  "lib/app-url.ts"
]);
const blockedPatterns = [
  /https?:\/\/localhost(?::\d+)?/i,
  /https?:\/\/127\.0\.0\.1(?::\d+)?/i,
  /localhost:(8000|3000|3001|3007)\b/i,
  /127\.0\.0\.1:(8000|3000|3001|3007)\b/i
];

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);

    if (stat.isDirectory()) {
      if (["node_modules", ".next", ".git"].includes(entry)) continue;
      walk(path, files);
      continue;
    }

    files.push(path);
  }

  return files;
}

const violations = [];

for (const dir of runtimeDirs) {
  const fullDir = join(root, dir);

  for (const file of walk(fullDir)) {
    const rel = relative(root, file);
    if (allowedFiles.has(rel)) continue;
    if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(rel)) continue;

    const source = readFileSync(file, "utf8");
    const lines = source.split(/\r?\n/);

    lines.forEach((line, index) => {
      if (blockedPatterns.some((pattern) => pattern.test(line))) {
        violations.push(`${rel}:${index + 1}: ${line.trim()}`);
      }
    });
  }
}

const deploymentEnv = process.env.VERCEL === "1" || process.env.CI === "true";

if (deploymentEnv && process.env.NODE_ENV === "production") {
  for (const key of ["NEXT_PUBLIC_APP_URL", "AUTO_APPLY_BACKEND_URL"]) {
    const value = process.env[key] || "";
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\b/i.test(value)) {
      violations.push(`${key}: must not point to localhost in production deployment`);
    }
  }
}

if (violations.length) {
  console.error("Localhost API URL check failed:");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log("No hardcoded localhost API URLs found in runtime source.");
