import { clsx } from "clsx";
import { Readiness } from "@/lib/types";

export function cn(...inputs: Array<string | false | null | undefined>) {
  return clsx(inputs);
}

export function getReadiness(score: number): Readiness {
  if (score >= 70) return "Ready to Apply";
  if (score >= 50) return "Review Needed";
  return "Not Recommended";
}

export function getReadinessTone(readiness: Readiness) {
  switch (readiness) {
    case "Ready to Apply":
      return "text-slate-100 border-orange-300/40 bg-gradient-to-r from-orange-400/25 via-orange-500/18 to-orange-700/12 shadow-[0_0_28px_rgba(255,138,61,0.2)]";
    case "Review Needed":
      return "text-slate-100 border-orange-300/25 bg-gradient-to-r from-orange-500/14 to-orange-400/8";
    default:
      return "text-slate-400 border-orange-950/40 bg-gradient-to-r from-black/70 to-orange-950/10";
  }
}

export function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(amount);
}

export function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium"
  }).format(new Date(date));
}

export function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
