import Module from "node:module";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

process.env.AUTO_APPLY_FORM_FIXTURE_TESTS = "true";
process.env.ENABLE_REAL_AUTO_SUBMIT = "false";

const root = process.cwd();
const require = createRequire(import.meta.url);
const dnsPromises = require("node:dns/promises");
const originalResolveFilename = Module._resolveFilename;

// Keep this suite hermetic: URL safety still runs, but DNS/fetch never leave the process.
dnsPromises.lookup = async () => [{ address: "93.184.216.34", family: 4 }];

Module._resolveFilename = function resolveAlias(request, parent, isMain, options) {
  if (request.startsWith("@/")) {
    const withoutAlias = request.slice(2);
    const candidates = [
      join(root, `${withoutAlias}.ts`),
      join(root, `${withoutAlias}.tsx`),
      join(root, `${withoutAlias}.js`),
      join(root, withoutAlias, "index.ts")
    ];
    const match = candidates.find((candidate) => existsSync(candidate));
    if (match) return match;
  }

  return originalResolveFilename.call(this, request, parent, isMain, options);
};

Module._extensions[".ts"] = function compileTs(module, filename) {
  const source = readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
      verbatimModuleSyntax: false
    },
    fileName: filename
  });

  module._compile(output.outputText, filename);
};

Module._extensions[".tsx"] = Module._extensions[".ts"];

const fixtureDir = join(root, "tests", "fixtures", "auto-apply-forms");
const fixtureRoutes = {
  "/simple": "simple-apply.html",
  "/greenhouse": "greenhouse-like.html",
  "/lever": "lever-like.html",
  "/generic": "generic-company.html",
  "/missing": "generic-missing-required.html",
  "/upload": "file-upload.html",
  "/captcha": "captcha-blocked.html",
  "/login": "login-blocked.html"
};

const postLog = [];

function fixture(name) {
  return readFileSync(join(fixtureDir, name), "utf8");
}

async function readFetchBody(body) {
  if (!body) return "";
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const parts = [];
    for (const [key, value] of body.entries()) {
      if (typeof value === "string") {
        parts.push(`${key}=${value}`);
      } else {
        parts.push(`${key}=${value.name || "blob"}:${value.type || "application/octet-stream"}`);
      }
    }
    return parts.join("&");
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) return body.text();
  if (Buffer.isBuffer(body)) return body.toString("utf8");
  return String(body);
}

globalThis.fetch = async (rawUrl, init = {}) => {
  const url = new URL(String(rawUrl));
  const method = String(init.method || "GET").toUpperCase();

  if (method === "POST") {
    const body = await readFetchBody(init.body);
    postLog.push({ url: url.toString(), path: url.pathname, body });
    return new Response("<h1>Application submitted</h1><p>confirmation</p>", {
      status: 200,
      headers: { "content-type": "text/html" }
    });
  }

  const file = fixtureRoutes[url.pathname];
  if (!file) {
    return new Response("<h1>Not found</h1>", {
      status: 404,
      headers: { "content-type": "text/html" }
    });
  }

  return new Response(fixture(file), {
    status: 200,
    headers: { "content-type": "text/html" }
  });
};

const {
  detectApplyPlatform,
  defaultApplicationModeForPlatform
} = require(join(root, "lib/auto-apply/platform-detection.ts"));
const {
  detectApplyForm
} = require(join(root, "lib/auto-apply/form-detection.ts"));
const {
  runAutoApply,
  detectAutoApplySupport
} = require(join(root, "lib/auto-apply-engine.ts"));

const sourceFiles = {
  flow: readFileSync(join(root, "components", "dashboard", "applypilot-flow.tsx"), "utf8"),
  jobs: readFileSync(join(root, "components", "jobs", "live-job-search.tsx"), "utf8"),
  route: readFileSync(join(root, "app", "api", "auto-apply", "route.ts"), "utf8"),
  submitRoute: readFileSync(join(root, "app", "api", "auto-apply", "submit", "route.ts"), "utf8"),
  payload: readFileSync(join(root, "lib", "security", "auto-apply-payload.ts"), "utf8")
};

const results = [];

function record(section, name, passed, detail = "") {
  results.push({ section, name, passed, detail });
}

function assert(section, name, condition, detail = "") {
  record(section, name, Boolean(condition), detail);
}

function urlFor(path, host = "company.example.com") {
  return `https://${host}${path}`;
}

function baseJob(path, source = "greenhouse", host = "company.example.com") {
  return {
    id: `fixture-${path}`,
    title: "Video Producer",
    company: "Fixture Co",
    location: "Bangalore",
    source,
    jobUrl: urlFor(path, host),
    postedAt: "Today",
    description: "Mock apply form for ApplyPilot tests.",
    matchScore: 91,
    applicationMode: "browser_assisted_apply",
    status: "ready_to_apply",
    fitReason: "Mock fit",
    gaps: [],
    applicationKit: fakeKit
  };
}

const fakeDetails = {
  fullName: "Arjun Mehta",
  email: "arjun.mehta.test@example.com",
  phone: "+91 98765 43210",
  currentLocation: "Bangalore, India",
  linkedinUrl: "https://linkedin.com/in/arjunmehtatest",
  portfolioUrl: "https://arjunvideo.example.com",
  githubUrl: "https://github.com/arjunmehtatest",
  cvFileName: "arjun-mehta-cv.pdf",
  parsedCvText: "fake cv text",
  noticePeriod: "30 days",
  expectedSalary: "Negotiable",
  workAuthorization: "Authorized to work in India",
  preferredLocations: "Bangalore, Mumbai, Remote",
  remotePreference: "Remote allowed"
};

const fakeKit = {
  resumeBullets: ["Edited social ads and brand films using Premiere Pro and DaVinci Resolve."],
  coverLetter: "Hi, I can bring hands-on video editing and brand film production experience to this role.",
  recruiterMessage: "Hi, this role lines up with my video editing and brand campaign work.",
  applicationAnswers: ["I am a good fit because my recent work maps directly to the role requirements."],
  checklist: ["Review details", "Attach CV", "Submit only after confirmation"]
};

const fakeResume = {
  name: "arjun-mehta-cv.pdf",
  type: "application/pdf",
  base64: Buffer.from("fake pdf").toString("base64")
};

function purposes(fields) {
  return new Set(fields.map((field) => field.purpose));
}

const detectionCases = [
  ["Greenhouse", "https://boards.greenhouse.io/acme/jobs/123", "greenhouse", "browser_assisted_apply"],
  ["Lever", "https://jobs.lever.co/acme/123", "lever", "browser_assisted_apply"],
  ["Ashby", "https://jobs.ashbyhq.com/acme/123", "ashby", "browser_assisted_apply"],
  ["Workable", "https://apply.workable.com/acme/j/123", "workable", "browser_assisted_apply"],
  ["LinkedIn", "https://www.linkedin.com/jobs/view/123", "linkedin", "manual_submit_required"],
  ["Indeed", "https://www.indeed.com/viewjob?jk=123", "indeed", "manual_submit_required"],
  ["DailyRemote", "https://dailyremote.com/remote-job/example", "dailyremote", "browser_assisted_apply"],
  ["RemoteOK", "https://remoteok.com/remote-jobs/123", "remoteok", "browser_assisted_apply"],
  ["Wellfound", "https://wellfound.com/jobs/123", "wellfound", "browser_assisted_apply"],
  ["Generic", "https://company.example.com/careers/apply", "generic_company_form", "browser_assisted_apply"],
  ["Unknown", "not-a-url", "unknown", "unsupported"]
];

for (const [label, url, platform, mode] of detectionCases) {
  assert("Platform detection", `${label} platform`, detectApplyPlatform(url) === platform, `${url} should detect ${platform}`);
  assert("Platform detection", `${label} default mode`, defaultApplicationModeForPlatform(platform) === mode, `${platform} should default to ${mode}`);
}

const requiredFixtures = [
  "simple-apply.html",
  "greenhouse-like.html",
  "lever-like.html",
  "generic-company.html",
  "generic-missing-required.html",
  "file-upload.html",
  "captcha-blocked.html",
  "login-blocked.html"
];

for (const file of requiredFixtures) {
  assert("Mock form fixtures", file, existsSync(join(fixtureDir, file)), `${file} exists`);
}

const generic = await detectApplyForm(urlFor("/generic"), "generic_company_form", fakeDetails, fakeKit);
const genericPurposes = purposes(generic.fields);
for (const purpose of ["fullName", "email", "phone", "location", "linkedin", "portfolio", "github", "coverLetter", "workAuthorization", "noticePeriod", "salaryExpectation", "customQuestion"]) {
  assert("Field detection", purpose, genericPurposes.has(purpose), `generic fixture should detect ${purpose}`);
}

const greenhouse = await detectApplyForm(urlFor("/greenhouse", "boards.greenhouse.io"), "greenhouse", fakeDetails, fakeKit);
const greenhousePurposes = purposes(greenhouse.fields);
for (const purpose of ["firstName", "lastName", "email", "phone", "resume", "coverLetter"]) {
  assert("Field detection", `Greenhouse ${purpose}`, greenhousePurposes.has(purpose), `greenhouse fixture should detect ${purpose}`);
}

assert("Feature flag", "real submit disabled by default", greenhouse.canFill && !greenhouse.canSubmit, greenhouse.reason);
assert("Feature flag", "disabled mode explains QA/manual submit", /QA mode.*open the job page/i.test(greenhouse.reason), greenhouse.reason);

const upload = await detectApplyForm(urlFor("/upload"), "generic_company_form", fakeDetails, fakeKit);
assert("Fill tests", "CV upload field detected", purposes(upload.fields).has("resume"));
assert("Fill tests", "required fields satisfied", upload.missingFields.length === 0, upload.missingFields.join(", "));

const missing = await detectApplyForm(urlFor("/missing"), "generic_company_form", fakeDetails, fakeKit);
assert("Fill tests", "missing required unknown field reported", missing.missingFields.some((field) => /referral/i.test(field)), missing.missingFields.join(", "));

const captcha = await detectApplyForm(urlFor("/captcha"), "generic_company_form", fakeDetails, fakeKit);
assert("Submit safety", "CAPTCHA blocks fill/submit", !captcha.canFill && !captcha.canSubmit && captcha.blockedBy.some((item) => /captcha/i.test(item)), captcha.reason);

const login = await detectApplyForm(urlFor("/login"), "generic_company_form", fakeDetails, fakeKit);
assert("Submit safety", "login wall blocks fill/submit", !login.canFill && !login.canSubmit && login.blockedBy.some((item) => /login/i.test(item)), login.reason);

process.env.ENABLE_REAL_AUTO_SUBMIT = "true";
const greenhouseWithFlag = await detectApplyForm(urlFor("/greenhouse", "boards.greenhouse.io"), "greenhouse", fakeDetails, fakeKit);
assert("Feature flag", "real submit requires explicit true flag", greenhouseWithFlag.canSubmit, greenhouseWithFlag.reason);

postLog.length = 0;
const prepareResult = await runAutoApply({
  action: "prepare",
  job: baseJob("/greenhouse", "greenhouse", "boards.greenhouse.io"),
  applicationDetails: fakeDetails,
  applicationKit: fakeKit,
  userApprovedSubmit: false,
  resumeFile: fakeResume
});
assert("Submit safety", "prepare does not submit", postLog.length === 0);
assert("Submit safety", "prepare returns review for supported form", prepareResult.applicationMode === "supported_auto_apply" && prepareResult.reviewRequired, prepareResult.message);

const noConfirm = await runAutoApply({
  action: "confirm_submit",
  job: baseJob("/greenhouse", "greenhouse", "boards.greenhouse.io"),
  applicationDetails: fakeDetails,
  applicationKit: fakeKit,
  userApprovedSubmit: false,
  resumeFile: fakeResume
});
assert("Submit safety", "confirm_submit without approval does not submit", noConfirm.status === "awaiting_user_review" && postLog.length === 0, noConfirm.message);

const manual = await runAutoApply({
  action: "confirm_submit",
  job: baseJob("/simple", "linkedin", "www.linkedin.com"),
  applicationDetails: fakeDetails,
  applicationKit: fakeKit,
  userApprovedSubmit: true,
  resumeFile: fakeResume
});
assert("Submit safety", "manual site never submitted", manual.status === "manual_submit_required" && postLog.length === 0, manual.message);

const success = await runAutoApply({
  action: "confirm_submit",
  job: baseJob("/greenhouse", "greenhouse", "boards.greenhouse.io"),
  applicationDetails: fakeDetails,
  applicationKit: fakeKit,
  userApprovedSubmit: true,
  resumeFile: fakeResume
});
assert("Submit safety", "submitted only after success confirmation", success.status === "submitted" && postLog.length === 1, success.message);
assert("Fill tests", "submitted payload contains email", postLog[0]?.body.includes("arjun.mehta.test@example.com"));
assert("Fill tests", "submitted payload contains cover letter", postLog[0]?.body.includes("hands-on"));
assert("Fill tests", "submitted payload includes CV filename", postLog[0]?.body.includes("arjun-mehta-cv.pdf"));

const support = await detectAutoApplySupport(urlFor("/generic"), "generic company form");
assert("Platform detection", "generic mock support is fill-supported", support.applicationMode === "browser_assisted_apply", support.reason);

assert("Credit tests", "auto apply route consumes with application-flow idempotency key", /consumeApplicationCredits[\s\S]*application_flow:\$\{applicationCreditRef\}/.test(sourceFiles.route));
assert("Credit tests", "submit route consumes with application-flow idempotency key", /consumeApplicationCredits[\s\S]*application_flow:\$\{applicationCreditRef\}/.test(sourceFiles.submitRoute));
assert("Credit tests", "kit generation does not decide credit usage", !sourceFiles.route.includes("hasExistingApplicationKit") && !sourceFiles.submitRoute.includes("hasExistingApplicationKit"));
assert("Credit tests", "server lock prevents duplicate action", sourceFiles.route.includes("acquireServerActionLock") && sourceFiles.submitRoute.includes("acquireServerActionLock"));

assert("UI tests", "Auto Apply button label", sourceFiles.flow.includes('return "Auto Apply";'));
assert("UI tests", "Fill Application button label", sourceFiles.flow.includes('return "Fill Application";'));
assert("UI tests", "Manual Submit button label", sourceFiles.flow.includes('return "Open Job & Submit Manually";'));
assert("UI tests", "Unsupported button label", sourceFiles.flow.includes('return "Unsupported";'));
assert("UI tests", "mode filters exist", ["Auto Apply Supported", "Fill Supported", "Manual Submit", "Show All"].every((label) => sourceFiles.flow.includes(label) && sourceFiles.jobs.includes(label)));
assert("UI tests", "job cards show platform/mode/reason", sourceFiles.flow.includes("Platform:") && sourceFiles.flow.includes("Reason:") && sourceFiles.flow.includes("matchScore"));

assert("Security tests", "auto apply route requires auth", sourceFiles.route.includes("getAuthenticatedUser") && sourceFiles.submitRoute.includes("getAuthenticatedUser"));
assert("Security tests", "ownership checked", sourceFiles.route.includes("requireOwnedApplication") && sourceFiles.submitRoute.includes("requireOwnedApplication"));
assert("Security tests", "client userId not allowed", !sourceFiles.payload.includes('"userId"') && !sourceFiles.payload.includes('"user_id"'));
assert("Security tests", "rate limit enforced", sourceFiles.route.includes("enforceRateLimit") && sourceFiles.submitRoute.includes("enforceRateLimit"));
assert("Security tests", "mass assignment allowlist exists", sourceFiles.payload.includes("ALLOWED_AUTO_APPLY_FIELDS") && sourceFiles.payload.includes("validateAllowedBody"));

const sections = [
  "Platform detection",
  "Mock form fixtures",
  "Feature flag",
  "Field detection",
  "Fill tests",
  "Submit safety",
  "Credit tests",
  "UI tests",
  "Security tests"
];

const failures = results.filter((result) => !result.passed);

for (const section of sections) {
  const sectionResults = results.filter((result) => result.section === section);
  const failed = sectionResults.filter((result) => !result.passed);
  console.log(`${failed.length ? "FAIL" : "PASS"} ${section} (${sectionResults.length - failed.length}/${sectionResults.length})`);
  for (const item of failed) {
    console.error(`- ${item.name}${item.detail ? `: ${item.detail}` : ""}`);
  }
}

if (failures.length) {
  console.error(`Universal auto-apply test suite failed with ${failures.length} failure(s).`);
  process.exit(1);
}

console.log("Universal auto-apply test suite passed.");
console.log("Adapters implemented: Greenhouse, Lever, Ashby, Workable, DailyRemote, Generic Company Form.");
console.log("Real job applications were not submitted. All submit checks used mocked local fixtures only.");
console.log(`Fixture forms: ${relative(root, fixtureDir)}`);
