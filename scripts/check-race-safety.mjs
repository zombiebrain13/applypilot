import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20260501_enable_rls.sql", "utf8");
const store = readFileSync("lib/store.ts", "utf8");
const creditsRoute = readFileSync("app/api/credits/consume/route.ts", "utf8");
const dashboardFlow = readFileSync("components/dashboard/applypilot-flow.tsx", "utf8");

const checks = [
  {
    ok: migration.includes("credit_transactions_user_idempotency_key_unique"),
    message: "Missing unique idempotency index for credit transactions."
  },
  {
    ok: migration.includes("applications_user_job_link_unique"),
    message: "Missing unique user/job link index for applications."
  },
  {
    ok: migration.includes("payments_gateway_order_id_unique") && migration.includes("payments_gateway_payment_id_unique"),
    message: "Missing unique payment gateway indexes."
  },
  {
    ok: /for update/i.test(migration),
    message: "Credit RPCs must lock wallet rows with FOR UPDATE."
  },
  {
    ok: store.includes("transaction_idempotency_key"),
    message: "Store credit/payment calls must pass transaction idempotency keys."
  },
  {
    ok: creditsRoute.includes("idempotencyKey"),
    message: "Credit consume route must accept and forward idempotencyKey."
  },
  {
    ok: dashboardFlow.includes("applicationFlowCreditKey"),
    message: "Frontend apply actions must send stable application-flow idempotency keys."
  }
];

const failures = checks.filter((check) => !check.ok);

if (failures.length) {
  console.error("Race-safety checks failed:");
  for (const failure of failures) console.error(`- ${failure.message}`);
  process.exit(1);
}

console.log("Race-safety checks passed.");
