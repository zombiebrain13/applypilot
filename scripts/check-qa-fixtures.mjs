import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const cvDir = join(root, "tests", "fixtures", "cvs");
const expectedFiles = [
  "video-editor.txt",
  "cinematographer.txt",
  "product-designer.txt",
  "frontend-developer.txt",
  "creative-producer.txt",
  "social-media-manager.txt",
  "motion-designer.txt",
  "content-writer.txt",
  "product-manager.txt",
  "ai-product-builder.txt"
];
const requiredLabels = ["Name:", "Email:", "Phone:", "Location:", "Role:", "Summary:", "Skills:", "Tools:", "Preferred Locations:", "Remote Preference:"];
const errors = [];
const files = new Set(readdirSync(cvDir));

for (const file of expectedFiles) {
  if (!files.has(file)) {
    errors.push(`Missing fixture: ${file}`);
    continue;
  }

  const text = readFileSync(join(cvDir, file), "utf8");

  for (const label of requiredLabels) {
    if (!text.includes(label)) errors.push(`${file}: missing ${label}`);
  }

  if (!/[a-z0-9._%+-]+@example\.com/i.test(text)) errors.push(`${file}: must use fake example.com email`);
  if (!/https?:\/\/[^\s]+\.example\.com|https?:\/\/[^\s]+\.example\.com|https?:\/\/rheakapoor\.design|https?:\/\/karanshah\.dev|https?:\/\/vikramrao\.pm|https?:\/\/studioassist\.netlify\.app/.test(text)) {
    errors.push(`${file}: portfolio must be fake/example or approved test URL`);
  }
  if (/\bL[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}T\b/i.test(text)
    || /\bhttps:\/\/B[a-z0-9.-]+\.[a-z]{2,}\b/.test(text)
    || /\boutlook\.co\b(?!m)/i.test(text)) {
    errors.push(`${file}: contains dirty PDF extraction artifact pattern`);
  }
}

if (errors.length) {
  console.error("QA fixture check failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`QA fixtures ready: ${expectedFiles.length} fake CVs validated.`);
