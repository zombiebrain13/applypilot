import { NextResponse } from "next/server";
import { clearDevAuthCookies } from "@/lib/dev-auth";

export async function POST() {
  await clearDevAuthCookies();

  return NextResponse.json({
    success: true,
    message: "Signed out."
  });
}
