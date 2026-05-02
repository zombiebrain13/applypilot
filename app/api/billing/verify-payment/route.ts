import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { getPaymentPlan, getRazorpayConfig, verifyRazorpayPaymentSignature } from "@/lib/payments";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { getOwnedPaymentByGatewayOrder, recordPayment } from "@/lib/store";
import { isDevelopmentTestUser } from "@/lib/dev-auth";

export const runtime = "nodejs";

const ALLOWED_VERIFY_PAYMENT_FIELDS = ["razorpay_order_id", "razorpay_payment_id", "razorpay_signature"] as const;

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "billing-verify-payment",
      ...RATE_LIMITS.billing
    });
    if (rateLimited) return rateLimited;

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_VERIFY_PAYMENT_FIELDS);
    const razorpayOrderId = String(body.razorpay_order_id || "");
    const razorpayPaymentId = String(body.razorpay_payment_id || "");
    const razorpaySignature = String(body.razorpay_signature || "");
    const config = getRazorpayConfig();
    const user = await getAuthenticatedUser(request);

    if (!user) return unauthorizedResponse();

    if (isDevelopmentTestUser(user)) {
      return NextResponse.json({
        error: "Development test account uses local test credits only. Payments are disabled for test login."
      }, { status: 403 });
    }

    if (!config.configured) {
      return NextResponse.json({ error: "Payments are not configured yet. Please check back soon." }, { status: 503 });
    }

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return NextResponse.json({ error: "Missing Razorpay verification fields." }, { status: 400 });
    }

    const pendingPayment = await getOwnedPaymentByGatewayOrder(razorpayOrderId, user.id);

    if (!pendingPayment) {
      return NextResponse.json({ error: "Resource not found or access denied." }, { status: 404 });
    }

    const signatureValid = verifyRazorpayPaymentSignature({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
      keySecret: config.keySecret
    });

    if (!signatureValid) {
      return NextResponse.json({ error: "Payment verification failed." }, { status: 400 });
    }

    const razorpay = new Razorpay({
      key_id: config.keyId,
      key_secret: config.keySecret
    });
    const order = await razorpay.orders.fetch(razorpayOrderId);
    const payment = await razorpay.payments.fetch(razorpayPaymentId);
    const planId = String(order.notes?.planId || "");
    const plan = getPaymentPlan(planId);

    if (!plan) {
      return NextResponse.json({ error: "Payment plan could not be verified." }, { status: 400 });
    }

    if (
      pendingPayment.plan_name !== plan.name ||
      Number(pendingPayment.amount) !== plan.amount ||
      Number(pendingPayment.credits_added) !== plan.credits
    ) {
      return NextResponse.json({ error: "Payment plan could not be verified." }, { status: 400 });
    }

    if (Number(order.amount) !== plan.amount * 100 || order.currency !== "INR") {
      return NextResponse.json({ error: "Payment amount could not be verified." }, { status: 400 });
    }

    const orderUserId = String(order.notes?.userId || "");

    if (orderUserId && orderUserId !== user.id) {
      return NextResponse.json({ error: "Payment user could not be verified." }, { status: 403 });
    }

    if (String(payment.order_id || "") !== razorpayOrderId) {
      return NextResponse.json({ error: "Payment order could not be verified." }, { status: 400 });
    }

    if (payment.status !== "captured" && !payment.captured) {
      return NextResponse.json({ error: "Payment is not captured yet." }, { status: 409 });
    }

    await recordPayment(plan, razorpayPaymentId, user, razorpayOrderId);

    return NextResponse.json({
      success: true,
      message: config.mode === "test" ? "Test payment verified. Test credits added." : "Payment verified. Credits added.",
      credits: plan.credits,
      planId: plan.id,
      mode: config.mode
    });
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[billing/verify-payment] Failed", error);
    return NextResponse.json({ error: "Payment verification failed." }, { status: 500 });
  }
}
