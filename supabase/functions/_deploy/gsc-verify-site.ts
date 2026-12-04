/**
 * Self-contained deployment build of gsc-verify-site.
 *
 * The function that runs in production is this file: it inlines the admin check
 * and the Google Search Console helpers so the deployed code can never drift
 * from a cached copy of a remote import.
 *
 * Credentials, in order of preference:
 *  1. GOOGLE_SERVICE_ACCOUNT_JSON — direct Google APIs (service account).
 *  2. GOOGLE_SEARCH_CONSOLE_API_KEY + LOVABLE_API_KEY — connector gateway.
 * PUBLIC_APP_URL defaults to the live Vercel site.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "https://esm.sh/zod@3.23.8";

const GOOGLE_BASE = "https://www.googleapis.com";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/webmasters",
  "https://www.googleapis.com/auth/siteverification",
].join(" ");

const SITE_URL = (Deno.env.get("PUBLIC_APP_URL") || "https://craft-your-journey-ecru.vercel.app")
  .replace(/\/+$/, "") + "/";
const SITEMAP_URL = `${SITE_URL.replace(/\/$/, "")}/sitemap.xml`;

const Body = z.object({ mode: z.enum(["token", "verify", "add", "status"]) });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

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

async function googleAccessToken(): Promise<string | null> {
  const raw = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
  if (!raw) return null;

  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt > now + 60) return cachedToken.token;

  let account: { client_email?: string; private_key?: string };
  try {
    account = JSON.parse(raw);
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

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${signingInput}.${base64UrlFromBytes(signature)}`,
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
  cachedToken = { token: body.access_token, expiresAt: now + (body.expires_in ?? 3600) };
  return cachedToken.token;
}

function gatewayHeaders(): Record<string, string> {
  const lovable = Deno.env.get("LOVABLE_API_KEY");
  const gsc = Deno.env.get("GOOGLE_SEARCH_CONSOLE_API_KEY");
  if (!lovable || !gsc) {
    throw new Error(
      "Search Console is not configured: set GOOGLE_SERVICE_ACCOUNT_JSON (direct Google access), " +
        "or both GOOGLE_SEARCH_CONSOLE_API_KEY and LOVABLE_API_KEY (connector gateway)",
    );
  }
  return {
    Authorization: `Bearer ${lovable}`,
    "X-Connection-Api-Key": gsc,
    "Content-Type": "application/json",
  };
}

async function gscFetch(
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

const encodeSite = (siteUrl: string) => encodeURIComponent(siteUrl);

async function requireAdmin(req: Request): Promise<{ userId: string; ip: string | null } | null> {
  const auth = req.headers.get("Authorization") ?? "";
  const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!jwt) return null;
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: u } = await userClient.auth.getUser();
  if (!u?.user) return null;
  const svc = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await svc.rpc("has_role", { _user_id: u.user.id, _role: "admin" });
  if (!ok) return null;
  return {
    userId: u.user.id,
    ip: req.headers.get("x-forwarded-for") ?? req.headers.get("cf-connecting-ip") ?? null,
  };
}

async function audit(userId: string, action: string, meta: Record<string, unknown>) {
  try {
    const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    await svc.from("audit_logs").insert({ user_id: userId, action, entity_type: "gsc", metadata: meta });
  } catch (_) { /* ignore */ }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const admin = await requireAdmin(req);
  if (!admin) return json(401, { error: "unauthorized" });

  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json(400, { error: "invalid body" });
  const { mode } = parsed.data;

  try {
    if (mode === "token") {
      const r = await gscFetch("/siteVerification/v1/token", {
        method: "POST",
        body: JSON.stringify({ site: { identifier: SITE_URL, type: "SITE" }, verificationMethod: "META" }),
      });
      await audit(admin.userId, "gsc.token_minted", { ip: admin.ip, ok: r.ok });
      return json(r.ok ? 200 : 502, { ok: r.ok, ...r.body });
    }

    if (mode === "verify") {
      const r = await gscFetch("/siteVerification/v1/webResource?verificationMethod=META", {
        method: "POST",
        body: JSON.stringify({ site: { identifier: SITE_URL, type: "SITE" } }),
      });
      await audit(admin.userId, "gsc.verify_attempt", { ip: admin.ip, status: r.status, body: r.body });
      return json(r.ok ? 200 : 502, { ok: r.ok, ...r.body });
    }

    if (mode === "add") {
      const add = await gscFetch(`/webmasters/v3/sites/${encodeSite(SITE_URL)}`, { method: "PUT" });
      const sm = await gscFetch(
        `/webmasters/v3/sites/${encodeSite(SITE_URL)}/sitemaps/${encodeSite(SITEMAP_URL)}`,
        { method: "PUT" },
      );
      await audit(admin.userId, "gsc.site_added", { ip: admin.ip, addStatus: add.status, sitemapStatus: sm.status });
      return json(200, { ok: add.ok && sm.ok, addStatus: add.status, sitemapStatus: sm.status });
    }

    const sites = await gscFetch("/webmasters/v3/sites");
    const verResources = await gscFetch("/siteVerification/v1/webResource");
    return json(200, {
      site: SITE_URL,
      sites: sites.body,
      verifications: verResources.body,
    });
  } catch (e) {
    const message = String((e as Error)?.message ?? e);
    if (/not configured|not valid json|missing client_email|rejected the service-account/i.test(message)) {
      return json(503, {
        error: "not_configured",
        message:
          "Search Console is not connected yet. Add GOOGLE_SERVICE_ACCOUNT_JSON (the service-account key file) as a function secret, add its client_email as an owner of the property, then retry.",
        detail: message,
      });
    }
    return json(500, { error: "gsc_request_failed", message });
  }
});
