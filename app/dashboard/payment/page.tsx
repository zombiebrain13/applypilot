import { DashboardShell } from "@/components/layout/dashboard-shell";
import { BillingClient } from "@/components/billing/billing-client";
import { getRazorpayConfig } from "@/lib/payments";
import type { CreditSummary } from "@/lib/store";

const emptyCredits: CreditSummary = {
  configured: false,
  userId: "",
  freeCreditsGranted: false,
  freeCreditsUsed: 0,
  paidCredits: 0,
  totalCredits: 0,
  paymentStatus: "not_configured"
};

export default async function PaymentPage() {
  const config = getRazorpayConfig();

  return (
    <DashboardShell
      activeHref="/dashboard/payment"
      title="Billing"
      description="Buy application credits through Razorpay. Credits unlock only after backend payment verification succeeds."
    >
      <BillingClient configured={config.configured} mode={config.mode} isDevelopment={process.env.NODE_ENV === "development"} credits={emptyCredits} />
    </DashboardShell>
  );
}
