function stripTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function isLocalhostUrl(value: string) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\b/i.test(value);
}

export function getAppBaseUrl() {
  if (typeof window !== "undefined") {
    return window.location.origin;
  }

  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredUrl) {
    if (process.env.NODE_ENV === "production" && isLocalhostUrl(configuredUrl)) {
      throw new Error("NEXT_PUBLIC_APP_URL cannot point to localhost in production.");
    }

    return stripTrailingSlash(configuredUrl);
  }

  if (process.env.VERCEL_URL) {
    return `https://${stripTrailingSlash(process.env.VERCEL_URL)}`;
  }

  if (process.env.NODE_ENV !== "production") {
    return "http://localhost:3000";
  }

  throw new Error("NEXT_PUBLIC_APP_URL is required when an absolute app URL is needed.");
}

export function getInternalApiUrl(path: string) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  if (typeof window !== "undefined") {
    return normalizedPath;
  }

  return `${getAppBaseUrl()}${normalizedPath}`;
}

export function getAutoApplyBackendUrl() {
  const value = process.env.AUTO_APPLY_BACKEND_URL?.trim();

  if (!value) return null;

  if (process.env.NODE_ENV === "production" && isLocalhostUrl(value)) {
    return null;
  }

  return stripTrailingSlash(value);
}

export function isAutoApplyBackendConfigured() {
  return Boolean(getAutoApplyBackendUrl());
}
