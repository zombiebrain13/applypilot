import { NextResponse } from "next/server";
import Razorpay from "razorpay";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/auth-server";
import { getPaymentPlan, getRazorpayConfig } from "@/lib/payments";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { unexpectedFieldsResponse, validateAllowedBody } from "@/lib/security/allowlist";
import { createPendingPaymentOrder } from "@/lib/store";
import { isDevelopmentTestUser } from "@/lib/dev-auth";

export const runtime = "nodejs";

const ALLOWED_CREATE_ORDER_FIELDS = ["planId"] as const;

export async function POST(request: Request) {
  try {
    const rateLimited = await enforceRateLimit(request, {
      namespace: "billing-create-order",
      ...RATE_LIMITS.billing
    });
    if (rateLimited) return rateLimited;

    const body = await request.json();
    validateAllowedBody(body, ALLOWED_CREATE_ORDER_FIELDS);
    const { planId } = body;
    const plan = getPaymentPlan(String(planId || ""));
    const config = getRazorpayConfig();
    const user = await getAuthenticatedUser(request);

    if (!plan) {
      return NextResponse.json({ error: "Invalid payment plan selected." }, { status: 400 });
    }

    if (!user) return unauthorizedResponse();

    if (isDevelopmentTestUser(user)) {
      return NextResponse.json({
        error: "Development test account uses local test credits only. Payments are disabled for test login."
      }, { status: 403 });
    }

    if (!config.configured) {
      return NextResponse.json({ error: "Payments are not configured yet. Please check back soon." }, { status: 503 });
    }

    const razorpay = new Razorpay({
      key_id: config.keyId,
      key_secret: config.keySecret
    });

    const order = await razorpay.orders.create({
      amount: plan.amount * 100,
      currency: "INR",
      receipt: `applypilot_${plan.id}_${Date.now()}`,
      notes: {
        userId: user.id,
        planId: plan.id,
        credits: String(plan.credits),
        mode: config.mode
      }
    });

    await createPendingPaymentOrder(plan, order.id, user);

    return NextResponse.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: config.publicKeyId,
      plan: {
        id: plan.id,
        name: plan.name,
        credits: plan.credits,
        amount: plan.amount
      },
      mode: config.mode
    });
  } catch (error) {
    const fieldsResponse = unexpectedFieldsResponse(error);
    if (fieldsResponse) return fieldsResponse;

    console.error("[billing/create-order] Failed", error);
    return NextResponse.json({ error: "Could not create payment order." }, { status: 500 });
  }
}
