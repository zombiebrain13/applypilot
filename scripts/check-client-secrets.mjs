import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const scanRoots = ["app", "components", "lib"];
const secretEnvNames = [
  "OPENAI_API_KEY",
  "JSEARCH_RAPIDAPI_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET"
];
const allowedClientEnvNames = new Set([
  "NODE_ENV",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_RAZORPAY_KEY_ID"
]);

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);

    if (stat.isDirectory()) {
      if (["node_modules", ".next", ".git"].includes(entry)) continue;
      walk(path, files);
      continue;
    }

    if (/\.(ts|tsx|js|jsx)$/.test(path)) files.push(path);
  }

  return files;
}

function isClientFile(source, relativePath) {
  return relativePath.startsWith("components/")
    || /^\s*["']use client["'];?/m.test(source);
}

const violations = [];

for (const scanRoot of scanRoots) {
  for (const file of walk(join(root, scanRoot))) {
    const relativePath = relative(root, file);
    const source = readFileSync(file, "utf8");
    const clientFile = isClientFile(source, relativePath);

    if (clientFile) {
      for (const secret of secretEnvNames) {
        if (source.includes(secret)) {
          violations.push(`${relativePath}: secret env reference ${secret} is in client/browser code`);
        }
      }

      for (const match of source.matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
        const envName = match[1];
        if (!allowedClientEnvNames.has(envName)) {
          violations.push(`${relativePath}: client code reads non-public env ${envName}`);
        }
      }

      for (const match of source.matchAll(/NEXT_PUBLIC_[A-Z0-9_]*(SECRET|KEY_SECRET)[A-Z0-9_]*/g)) {
        violations.push(`${relativePath}: public env name looks secret-like: ${match[0]}`);
      }
    }

    for (const match of source.matchAll(/console\.(log|warn|error|info)\([^)]*(OPENAI_API_KEY|JSEARCH_RAPIDAPI_KEY|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY|RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET)/gs)) {
      violations.push(`${relativePath}: console output references secret env name ${match[2]}`);
    }
  }
}

if (violations.length) {
  console.error("Client secret audit failed:");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log("No secret env references found in client/browser code.");
