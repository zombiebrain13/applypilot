import dns from "node:dns/promises";
import net from "node:net";

const DEFAULT_MAX_REDIRECTS = 3;

export class UnsafeUrlError extends Error {
  status = 400;

  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

type UrlSafetyOptions = {
  allowedDomains?: readonly string[];
  maxRedirects?: number;
  allowLocalhostForTests?: boolean;
};

function normalizeHostname(hostname: string) {
  return hostname.trim().toLowerCase().replace(/\.$/, "");
}

export function isSafeRelativePath(value: string | null | undefined, fallback = "/dashboard") {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  return value;
}

export function isHostnameAllowed(hostname: string, allowedDomains: readonly string[]) {
  const normalizedHost = normalizeHostname(hostname);

  return allowedDomains.some((domain) => {
    const normalizedDomain = normalizeHostname(domain);
    return normalizedHost === normalizedDomain || normalizedHost.endsWith(`.${normalizedDomain}`);
  });
}

function isLocalHostname(hostname: string) {
  const normalized = normalizeHostname(hostname);
  return normalized === "localhost" || normalized.endsWith(".localhost");
}

function isPrivateIpv4(ip: string) {
  const octets = ip.split(".").map((part) => Number(part));
  if (octets.length !== 4 || octets.some((part) => Number.isNaN(part))) return false;

  const [a, b] = octets;

  return a === 10
    || a === 127
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || a === 0;
}

function isPrivateIpv6(ip: string) {
  const normalized = ip.toLowerCase();

  return normalized === "::1"
    || normalized === "::"
    || normalized.startsWith("fc")
    || normalized.startsWith("fd")
    || normalized.startsWith("fe8")
    || normalized.startsWith("fe9")
    || normalized.startsWith("fea")
    || normalized.startsWith("feb");
}

function isPrivateIpAddress(address: string) {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return false;
}

async function assertPublicHostname(hostname: string, options: UrlSafetyOptions = {}) {
  const normalized = normalizeHostname(hostname);
  const allowLocalhostForTests = options.allowLocalhostForTests
    && process.env.NODE_ENV !== "production"
    && process.env.AUTO_APPLY_FORM_FIXTURE_TESTS === "true";

  if (!normalized) {
    throw new UnsafeUrlError("URL hostname is required.");
  }

  if (isLocalHostname(normalized) && !allowLocalhostForTests) {
    throw new UnsafeUrlError("Local or loopback URLs are not allowed.");
  }

  if (net.isIP(normalized)) {
    if (isPrivateIpAddress(normalized) && !allowLocalhostForTests) {
      throw new UnsafeUrlError("Private or loopback IP addresses are not allowed.");
    }
    return;
  }

  const records = await dns.lookup(normalized, { all: true, verbatim: true });

  if (!records.length) {
    throw new UnsafeUrlError("URL host could not be resolved.");
  }

  if (records.some((record) => isPrivateIpAddress(record.address)) && !allowLocalhostForTests) {
    throw new UnsafeUrlError("Private or loopback destinations are not allowed.");
  }
}

export async function assertSafeExternalUrl(rawUrl: string, options: UrlSafetyOptions = {}) {
  let parsed: URL;

  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new UnsafeUrlError("URL must be a valid absolute http(s) URL.");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new UnsafeUrlError("Only http(s) URLs are allowed.");
  }

  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError("Embedded credentials are not allowed in URLs.");
  }

  if (options.allowedDomains?.length && !isHostnameAllowed(parsed.hostname, options.allowedDomains)) {
    throw new UnsafeUrlError("URL host is not allowed.");
  }

  await assertPublicHostname(parsed.hostname, options);

  return parsed;
}

function isRedirectStatus(status: number) {
  return [301, 302, 303, 307, 308].includes(status);
}

export async function fetchSafeExternalUrl(
  rawUrl: string,
  init: RequestInit = {},
  options: UrlSafetyOptions = {}
) {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  let current = await assertSafeExternalUrl(rawUrl, options);

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const response = await fetch(current.toString(), {
      ...init,
      redirect: "manual"
    });

    if (!isRedirectStatus(response.status)) {
      return response;
    }

    const location = response.headers.get("location");

    if (!location) {
      throw new UnsafeUrlError("Redirect response is missing a location.");
    }

    if (redirectCount === maxRedirects) {
      throw new UnsafeUrlError("Too many redirects.");
    }

    current = await assertSafeExternalUrl(new URL(location, current).toString(), options);
  }

  throw new UnsafeUrlError("Could not resolve a safe destination.");
}
