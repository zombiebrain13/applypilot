import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const apiRoot = join(root, "app/api");
const violations = [];

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);

    if (stat.isDirectory()) {
      walk(path, files);
      continue;
    }

    if (path.endsWith("/route.ts")) files.push(path);
  }

  return files;
}

for (const file of walk(apiRoot)) {
  const rel = relative(root, file);
  const source = readFileSync(file, "utf8");
  const readsJson = /request\.json\(|req\.json\(/.test(source);
  const hasWriteHandler = /export async function (POST|PATCH|PUT)/.test(source);
  const validatesBody = /validateAllowedBody\(|sanitizeAutoApplyBody\(/.test(source);

  if (readsJson && hasWriteHandler && !validatesBody) {
    violations.push(`${rel}: JSON write route must validate body fields with an allowlist.`);
  }

  const dangerousPatterns = [
    /\.update\(\s*(body|payload|req\.body|requestBody)\s*\)/,
    /\.insert\(\s*(body|payload|req\.body|requestBody)\s*\)/,
    /\.upsert\(\s*(body|payload|req\.body|requestBody)\s*\)/
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(source)) {
      violations.push(`${rel}: possible raw request body database write (${pattern}).`);
    }
  }
}

if (violations.length) {
  console.error("Mass assignment check failed:");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log("Mass assignment check passed. Write routes use allowlists.");
