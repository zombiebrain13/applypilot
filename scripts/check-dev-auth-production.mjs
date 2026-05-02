const devBypassEnabled = process.env.ENABLE_DEV_AUTH_BYPASS === "true";
const productionLike = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

if (productionLike && devBypassEnabled) {
  console.error("Development safety check failed:");
  if (devBypassEnabled) {
    console.error("- ENABLE_DEV_AUTH_BYPASS must not be set to true in production or Vercel.");
  }
  console.error("- Remove development-only flags from Vercel environment variables before deploying.");
  process.exit(1);
}

console.log("Development auth bypass is disabled for production deployment.");
