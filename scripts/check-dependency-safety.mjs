import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const sections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const violations = [];
const looseVersionPatterns = [
  /^\*$/,
  /^latest$/i,
  /^next$/i,
  /^>=/,
  /^>/,
  /^file:/,
  /^git\+/,
  /^https?:/
];

for (const section of sections) {
  const deps = manifest[section] || {};

  for (const [name, version] of Object.entries(deps)) {
    if (typeof version !== "string") {
      violations.push(`${section}.${name}: version must be a string`);
      continue;
    }

    if (looseVersionPatterns.some((pattern) => pattern.test(version))) {
      violations.push(`${section}.${name}: avoid loose/unverified version "${version}"`);
    }
  }
}

if (violations.length) {
  console.error("Dependency safety check failed:");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log("Dependency safety check passed. No loose package versions found.");
