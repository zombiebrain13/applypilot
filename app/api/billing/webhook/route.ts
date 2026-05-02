import { NextResponse } from "next/server";
import { getPaymentPlan, getRazorpayConfig, verifyRazorpayWebhookSignature } from "@/lib/payments";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { recordPayment } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "billing-webhook",
      ...RATE_LIMITS.billing
    });
    if (rateLimited) return rateLimited;

    const config = getRazorpayConfig();

    if (!config.webhookSecret) {
      return NextResponse.json({ error: "Razorpay webhook secret is not configured." }, { status: 503 });
    }

    const rawBody = await request.text();
    const signature = request.headers.get("x-razorpay-signature") || "";
    const signatureValid = verifyRazorpayWebhookSignature({
      rawBody,
      signature,
      webhookSecret: config.webhookSecret
    });

    if (!signatureValid) {
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
    }

    const event = JSON.parse(rawBody);

    if (event.event !== "payment.captured") {
      return NextResponse.json({ received: true, ignored: true });
    }

    const payment = event.payload?.payment?.entity;
    const gatewayOrderId = String(payment?.order_id || "");
    const supabase = getSupabaseAdminClient();

    if (!gatewayOrderId || !supabase) {
      return NextResponse.json({ error: "Webhook order could not be verified." }, { status: 400 });
    }

    const { data: pendingPayment, error: paymentError } = await supabase
      .from("payments")
      .select("user_id, plan_name, amount, credits_added")
      .eq("gateway_order_id", gatewayOrderId)
      .maybeSingle();

    if (paymentError || !pendingPayment) {
      console.warn("Ownership check failed", {
        route: "payment-webhook",
        userId: "webhook",
        resourceId: gatewayOrderId
      });
      return NextResponse.json({ error: "Resource not found or access denied." }, { status: 404 });
    }

    const planId = String(payment?.notes?.planId || "");
    const plan = getPaymentPlan(planId);

    if (!plan) {
      return NextResponse.json({ error: "Webhook payment plan could not be verified." }, { status: 400 });
    }

    if (
      pendingPayment.plan_name !== plan.name ||
      Number(pendingPayment.amount) !== plan.amount ||
      Number(pendingPayment.credits_added) !== plan.credits
    ) {
      return NextResponse.json({ error: "Webhook payment plan could not be verified." }, { status: 400 });
    }

    await recordPayment(plan, payment?.id, { id: pendingPayment.user_id }, gatewayOrderId);

    return NextResponse.json({
      received: true,
      credits: plan.credits,
      planId: plan.id
    });
  } catch (error) {
    console.error("[billing/webhook] Failed", error);
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
