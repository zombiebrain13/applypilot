import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

const filesToCheck = [
  "lib/store.ts",
  "app/api/auto-apply/route.ts",
  "app/api/auto-apply/submit/route.ts",
  "app/api/billing/create-order/route.ts",
  "app/api/billing/verify-payment/route.ts",
  "app/api/billing/webhook/route.ts"
];

const forbiddenSnippets = [
  {
    file: "lib/store.ts",
    snippet: '.from("jobs").select("*").eq("id", id)',
    message: "Saved jobs must be loaded with id + user_id ownership checks."
  },
  {
    file: "app/api/billing/verify-payment/route.ts",
    snippet: "recordPayment(plan, razorpayPaymentId, user);",
    message: "Payment verification must bind Razorpay order id to the authenticated user."
  },
  {
    file: "app/api/billing/webhook/route.ts",
    snippet: "payment?.notes?.userId",
    message: "Webhook must not trust userId from Razorpay notes; load the server-created order row."
  }
];

for (const file of filesToCheck) {
  readFileSync(join(root, file), "utf8");
}

for (const rule of forbiddenSnippets) {
  const source = readFileSync(join(root, rule.file), "utf8");

  if (source.includes(rule.snippet)) {
    throw new Error(`${rule.file}: ${rule.message}`);
  }
}

const ownershipSource = readFileSync(join(root, "lib/auth/ownership.ts"), "utf8");
const requiredHelpers = [
  "requireOwnedApplication",
  "requireOwnedProfile",
  "requireOwnedWallet",
  "requireOwnedTrackerEntry",
  "requireOwnedPayment",
  "requireOwnedSavedJob"
];

for (const helper of requiredHelpers) {
  if (!ownershipSource.includes(`function ${helper}`)) {
    throw new Error(`Missing ownership helper: ${helper}`);
  }
}

console.log("IDOR ownership checks passed.");
