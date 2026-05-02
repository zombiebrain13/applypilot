"use client";

import { useEffect, useState } from "react";
import { getApiErrorMessage } from "@/lib/api-client-errors";
import { getAuthHeaders } from "@/lib/auth-client";
import { paymentPlans } from "@/lib/payment-plans";
import { CreditSummary } from "@/lib/store";
import { formatCurrency } from "@/lib/utils";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

type BillingClientProps = {
  configured: boolean;
  mode: "test" | "live";
  isDevelopment: boolean;
  credits: CreditSummary;
};

function loadRazorpayScript() {
  return new Promise<boolean>((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function BillingClient({ configured, mode, isDevelopment, credits }: BillingClientProps) {
  const [loadingPlanId, setLoadingPlanId] = useState("");
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState<{ credits: number; planId: string } | null>(null);
  const [creditSummary, setCreditSummary] = useState(credits);

  useEffect(() => {
    void refreshCredits();
  }, []);

  async function refreshCredits() {
    const response = await fetch("/api/credits/status", {
      headers: await getAuthHeaders()
    });
    const payload = await response.json();
    if (payload.credits) setCreditSummary(payload.credits);
  }

  async function startCheckout(planId: string) {
    if (loadingPlanId) return;

    if (creditSummary.isDevTestAccount) {
      setMessage("Development test account uses local test credits only. Real payments are disabled for test login.");
      return;
    }

    if (!configured) {
      setMessage("Payments are not configured yet. Please check back soon.");
      return;
    }

    setLoadingPlanId(planId);
    setMessage("");
    setSuccess(null);

    try {
      const scriptLoaded = await loadRazorpayScript();

      if (!scriptLoaded || !window.Razorpay) {
        throw new Error("Could not load Razorpay checkout.");
      }

      const orderResponse = await fetch("/api/billing/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
        body: JSON.stringify({ planId })
      });
      const orderPayload = await orderResponse.json();

      if (!orderResponse.ok) {
        throw new Error(getApiErrorMessage(orderResponse, orderPayload, "Could not create payment order."));
      }

      const razorpay = new window.Razorpay({
        key: orderPayload.keyId,
        amount: orderPayload.amount,
        currency: orderPayload.currency,
        name: "ApplyPilot",
        description: `${orderPayload.plan.name} credits`,
        order_id: orderPayload.orderId,
        notes: {
          planId: orderPayload.plan.id,
          credits: String(orderPayload.plan.credits)
        },
        handler: async (response: Record<string, string>) => {
          const verifyResponse = await fetch("/api/billing/verify-payment", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
            body: JSON.stringify(response)
          });
          const verifyPayload = await verifyResponse.json();

          if (!verifyResponse.ok) {
            throw new Error(getApiErrorMessage(verifyResponse, verifyPayload, "Payment verification failed."));
          }

          setSuccess({ credits: verifyPayload.credits, planId: verifyPayload.planId });
          setMessage(verifyPayload.message || "Payment verified. Credits added.");
          await refreshCredits();
          setLoadingPlanId("");
        },
        modal: {
          ondismiss: () => {
            setLoadingPlanId("");
            setMessage("Payment cancelled. No credits were added.");
          }
        }
      });

      razorpay.open();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Payment failed.");
      setLoadingPlanId("");
    }
  }

  async function addLocalTestCredit() {
    if (!creditSummary.isDevTestAccount) return;

    try {
      const response = await fetch("/api/credits/dev-test-credit", {
        method: "POST",
        headers: await getAuthHeaders()
      });
      const payload = await response.json();

      if (payload.credits) setCreditSummary(payload.credits);
      setMessage(response.ok ? payload.message || "1 local test credit added." : getApiErrorMessage(response, payload, "Could not add test credit."));
    } catch {
      setMessage("Could not add test credit.");
    }
  }

  return (
    <div className="space-y-6">
      <section className="card readable-card p-5">
        <p className="pill">Credit balance</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <div>
            <p className="text-3xl font-semibold text-slate-100">{creditSummary.totalCredits}</p>
            <p className="mt-1 text-xs text-slate-500">Credits remaining</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-slate-100">
              {creditSummary.isDevTestAccount
                ? `${creditSummary.totalCredits} local`
                : creditSummary.freeCreditsGranted && creditSummary.freeCreditsUsed === 0
                  ? "Available"
                  : "Used"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {creditSummary.isDevTestAccount ? "Test credit" : "Free credit"}
            </p>
          </div>
          <div>
            <p className="text-lg font-semibold text-slate-100">{creditSummary.paidCredits}</p>
            <p className="mt-1 text-xs text-slate-500">Purchased credits</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-slate-100">
              {creditSummary.isDevTestAccount ? "Dev test wallet" : configured ? `${mode} checkout` : "Not configured"}
            </p>
            <p className="mt-1 text-xs text-slate-500">Payment status</p>
          </div>
        </div>
      </section>

      {creditSummary.isDevTestAccount ? (
        <section className="card readable-card p-4 text-sm leading-6">
          <p>Development test account: starts with 0 credits. Add one local test credit when you need to test kit generation. Razorpay orders and real credit records are disabled for this session.</p>
          <button
            type="button"
            className="mt-4 inline-flex rounded-[14px] bg-[#1a1a1a] px-4 py-3 text-sm font-bold text-[#d4ff3a] hover:bg-[#050505]"
            onClick={() => void addLocalTestCredit()}
          >
            Add 1 test credit
          </button>
        </section>
      ) : null}

      {!configured && !creditSummary.isDevTestAccount ? (
        <section className="card readable-card p-4 text-sm leading-6">
          Payments are not configured yet. Please check back soon.
        </section>
      ) : null}

      {configured && isDevelopment && mode === "test" ? (
        <section className="card readable-card p-4 text-sm leading-6">
          Razorpay test mode is active. Checkout can run, but only verified test payments unlock test credits.
        </section>
      ) : null}

      {message ? (
        <section className={`card readable-card p-4 text-sm leading-6 ${success ? "billing-success" : ""}`}>
          {message}
          {success ? ` Plan: ${success.planId}. Credits: ${success.credits}.` : ""}
        </section>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-2">
        {paymentPlans.map((plan) => (
          <section key={plan.id} className="card readable-card p-6">
            <p className="pill">{configured ? `${mode === "test" ? "Test" : "Live"} Razorpay checkout` : "Payments unavailable"}</p>
            <h2 className="mt-4 text-2xl font-semibold text-slate-100">{plan.name}</h2>
            <p className="mt-3 text-4xl font-semibold text-slate-100">{formatCurrency(plan.amount)}</p>
            <p className="mt-3 text-sm text-slate-400">
              Adds {plan.credits} application credits only after Razorpay payment verification succeeds.
            </p>
            <button
              type="button"
              disabled={creditSummary.isDevTestAccount || !configured || loadingPlanId === plan.id}
              onClick={() => startCheckout(plan.id)}
              className="mt-6 inline-flex w-full items-center justify-center rounded-[14px] bg-[#1a1a1a] px-4 py-3 text-sm font-bold text-[#d4ff3a] hover:bg-[#050505] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {creditSummary.isDevTestAccount
                ? "Disabled for test login"
                : loadingPlanId === plan.id
                  ? "Opening checkout..."
                  : configured
                    ? "Pay with Razorpay"
                    : "Payments not configured"}
            </button>
          </section>
        ))}
      </section>
    </div>
  );
}
