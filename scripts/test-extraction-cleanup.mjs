import assert from "node:assert/strict";
import { cleanEmail, cleanUrl } from "../lib/extraction-cleanup.ts";

const cases = [
  {
    name: "strips PDF email wrapper artifacts",
    actual: cleanEmail("Lstev13jhnson@outlook.comT"),
    expected: "stev13jhnson@outlook.com"
  },
  {
    name: "preserves clean email",
    actual: cleanEmail("stev13jhnson@outlook.com"),
    expected: "stev13jhnson@outlook.com"
  },
  {
    name: "strips single URL artifact after protocol",
    actual: cleanUrl("https://Bstudioassist.netlify.app"),
    expected: "https://studioassist.netlify.app"
  },
  {
    name: "preserves clean URL",
    actual: cleanUrl("https://studioassist.netlify.app"),
    expected: "https://studioassist.netlify.app"
  }
];

for (const testCase of cases) {
  assert.equal(testCase.actual, testCase.expected, testCase.name);
}

console.log("extraction cleanup tests passed");
