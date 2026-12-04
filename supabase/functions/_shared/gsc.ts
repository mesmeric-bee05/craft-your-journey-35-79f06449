/**
 * Shared helpers for the Google Search Console connector.
 *
 * Two ways to reach Google:
 *  1. Direct Google APIs, used when GOOGLE_SERVICE_ACCOUNT_JSON is configured.
 *     This is the production path: the service account's email is added as an
 *     owner (or full user) of the Search Console property, and no third-party
 *     connector is involved.
 *  2. The Lovable connector gateway, kept only so old deployments keep working.
 *
 * The site URL comes from PUBLIC_APP_URL, defaulting to the live Vercel site.
 */

const GOOGLE_BASE = "https://www.googleapis.com";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/webmasters",
  "https://www.googleapis.com/auth/siteverification",
].join(" ");

export const SITE_URL = (Deno.env.get("PUBLIC_APP_URL") || "https://craft-your-journey-ecru.vercel.app")
  .replace(/\/+$/, "") + "/";
export const SITEMAP_URL = `${SITE_URL.replace(/\/$/, "")}/sitemap.xml`;

type ServiceAccount = { client_email?: string; private_key?: string };

let cachedToken: { token: string; expiresAt: number } | null = null;

function base64UrlFromString(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlFromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToPkcs8(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function serviceAccountConfigured(): boolean {
  return Boolean(Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON"));
}

async function googleAccessToken(): Promise<string | null> {
  const raw = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
  if (!raw) return null;

  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt > now + 60) return cachedToken.token;

  let account: ServiceAccount;
  try {
    account = JSON.parse(raw) as ServiceAccount;
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
  }
  if (!account.client_email || !account.private_key) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key");
  }

  const header = base64UrlFromString(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64UrlFromString(JSON.stringify({
    iss: account.client_email,
    scope: GOOGLE_SCOPES,
    aud: GOOGLE_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claims}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)),
  );
  const assertion = `${signingInput}.${base64UrlFromBytes(signature)}`;

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const text = await res.text();
  let body: { access_token?: string; expires_in?: number; error_description?: string } = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* keep empty */ }

  if (!res.ok || !body.access_token) {
    throw new Error(
      `Google rejected the service-account credentials (${res.status}): ${body.error_description ?? text.slice(0, 200)}`,
    );
  }

  cachedToken = {
    token: body.access_token,
    expiresAt: now + (body.expires_in ?? 3600),
  };
  return cachedToken.token;
}

function gatewayHeaders(): Record<string, string> {
  const lovable = Deno.env.get("LOVABLE_API_KEY");
  const gsc = Deno.env.get("GOOGLE_SEARCH_CONSOLE_API_KEY");
  if (!lovable || !gsc) {
    throw new Error(
      "Search Console credentials are not configured: set GOOGLE_SERVICE_ACCOUNT_JSON (direct Google access), " +
        "or both GOOGLE_SEARCH_CONSOLE_API_KEY and LOVABLE_API_KEY (connector gateway)",
    );
  }
  return {
    Authorization: `Bearer ${lovable}`,
    "X-Connection-Api-Key": gsc,
    "Content-Type": "application/json",
  };
}

export async function gscFetch(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: any; ok: boolean }> {
  const directToken = await googleAccessToken();
  const url = directToken
    ? `${GOOGLE_BASE}${path}`
    : `https://connector-gateway.lovable.dev/google_search_console${path}`;
  const headers = directToken
    ? { Authorization: `Bearer ${directToken}`, "Content-Type": "application/json", ...(init.headers ?? {}) }
    : { ...gatewayHeaders(), ...(init.headers ?? {}) };

  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let body: any;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 500) }; }
  return { status: res.status, body, ok: res.ok };
}

export function encodeSite(siteUrl: string) {
  return encodeURIComponent(siteUrl);
}
