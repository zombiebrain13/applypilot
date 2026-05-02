import crypto from "node:crypto";
import { paymentPlans } from "@/lib/payment-plans";

export { paymentPlans };

export function getPaymentPlan(planId: string) {
  return paymentPlans.find((plan) => plan.id === planId) || null;
}

function isRealEnvValue(value: string) {
  const normalized = value.trim().toLowerCase();
  return Boolean(
    normalized
    && !normalized.includes("placeholder")
    && !normalized.startsWith("your-")
    && normalized !== "changeme"
    && normalized !== "test"
  );
}

function isValidRazorpayKeyId(value: string) {
  return isRealEnvValue(value) && /^rzp_(test|live)_/i.test(value);
}

export function getRazorpayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
  const publicKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || "";
  const configured = Boolean(
    isValidRazorpayKeyId(keyId)
    && isRealEnvValue(keySecret)
    && isValidRazorpayKeyId(publicKeyId)
    && keyId === publicKeyId
  );
  const mode = (keyId.startsWith("rzp_test_") || publicKeyId.startsWith("rzp_test_") ? "test" : "live") as "test" | "live";

  return {
    configured,
    keyId,
    keySecret,
    publicKeyId,
    webhookSecret,
    mode
  };
}

export function verifyRazorpayPaymentSignature({
  orderId,
  paymentId,
  signature,
  keySecret
}: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}) {
  const expectedSignature = crypto
    .createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  if (expectedSignature.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(signature));
}

export function verifyRazorpayWebhookSignature({
  rawBody,
  signature,
  webhookSecret
}: {
  rawBody: string;
  signature: string;
  webhookSecret: string;
}) {
  const expectedSignature = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  if (expectedSignature.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(signature));
}
