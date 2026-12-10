/**
 * Manus → SmartReach AI marketing orchestration webhook.
 *
 * Manus signs every request (RSASSA-PKCS1-v1_5 over
 * `timestamp.full_request_url.sha256_hex(raw_body)`), so the payload can only be
 * trusted after the signature, the timestamp freshness and the body hash all
 * check out. Verified work is then persisted:
 *
 *   - `marketing_orchestration_events` keeps an immutable, idempotent record of
 *     every delivery (unique on `event_id`), including ones we cannot route yet.
 *   - `marketing_orchestration_jobs` holds the orchestratable job for an event
 *     that carries a `business_id`, linked by `task_id`.
 *
 * The function runs with `verify_jwt: false` because Manus authenticates with
 * its own signature; every database call uses the service role key, which never
 * leaves the server.
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const MAX_WEBHOOK_AGE_SECONDS = 300;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-webhook-signature, x-webhook-timestamp",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};


type Json = Record<string, unknown>;

function response(body: Json, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  // Secrets are sometimes stored with escaped newlines; normalise before use.
  const normalised = pem.replace(/\\n/g, "\n");
  const base64 = normalised
    .replace("-----BEGIN PUBLIC KEY-----", "")
    .replace("-----END PUBLIC KEY-----", "")
    .replace(/\s/g, "");
  return base64ToBytes(base64).buffer;
}

async function sha256Hex(body: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", body);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** True when the PEM actually contains a key body, not just the header line. */
export function pemLooksComplete(pem: string | undefined | null): boolean {
  if (!pem) return false;
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----[^-]+-----/g, "")
    .replace(/\s/g, "");
  return body.length > 100;
}

let cachedManusKey: { pem: string; fetchedAt: number } | null = null;

/**
 * The Manus API key may be stored under an older secret name that contains
 * spaces ("manus 2 api key"). Secret names cannot be renamed, so accept every
 * known spelling instead of asking for the value again.
 */
const MANUS_API_KEY_NAMES = ["MANUS_API_KEY", "manus 2 api key", "MANUS_2_API_KEY"];

export function manusApiKey(): string | undefined {
  for (const name of MANUS_API_KEY_NAMES) {
    const value = Deno.env.get(name);
    if (value && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

/** Last status seen per Manus endpoint, shown only on configuration errors. */
const keyFetchStatus: Record<string, number | string> = {};

/**
 * Fetches Manus's webhook signing key from their API when the stored secret is
 * missing or truncated. Needs the Manus API key; the result is cached for an hour.
 */
async function fetchManusPublicKey(): Promise<string | null> {
  const apiKey = manusApiKey();
  if (!apiKey) return null;
  if (cachedManusKey && Date.now() - cachedManusKey.fetchedAt < 3_600_000) return cachedManusKey.pem;

  const endpoints = [
    "https://api.manus.ai/v2/webhook.publicKey",
    "https://api.manus.ai/v1/webhook/public_key",
  ];
  for (const url of endpoints) {
    try {
      const res = await fetch(url, { headers: { "x-manus-api-key": apiKey } });
      keyFetchStatus[url] = res.status;
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        console.warn("Manus public key request failed", { url, status: res.status, body: text.slice(0, 200) });
        continue;
      }
      const body = await res.json().catch(() => null);
      const pem = (body as { public_key?: unknown } | null)?.public_key;
      if (typeof pem === "string" && pemLooksComplete(pem)) {
        cachedManusKey = { pem, fetchedAt: Date.now() };
        console.log("Manus public key fetched", { url, length: pem.length });
        return pem;
      }
      console.warn("Manus public key response unusable", {
        url,
        keys: body && typeof body === "object" ? Object.keys(body as object) : [],
      });
    } catch (error) {
      keyFetchStatus[url] = error instanceof Error ? error.message : String(error);
      console.warn("Manus public key request threw", {
        url,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return null;
}

async function resolveManusPublicKey(): Promise<string | null> {
  const stored = Deno.env.get("MANUS_WEBHOOK_PUBLIC_KEY");
  if (pemLooksComplete(stored)) return stored!;
  return await fetchManusPublicKey();
}

async function verifyManusSignature(request: Request, rawBody: Uint8Array): Promise<boolean> {
  const signature = request.headers.get("X-Webhook-Signature");
  const timestamp = request.headers.get("X-Webhook-Timestamp");
  const publicKeyPem = await resolveManusPublicKey();
  if (!signature || !timestamp || !publicKeyPem) return false;
  if (!/^\d+$/.test(timestamp)) return false;
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds)) return false;
  const aperture = Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds);
  if (aperture > MAX_WEBHOOK_AGE_SECONDS) return false;

  const bodyHash = await sha256Hex(rawBody);
  const signedContent = `${timestamp}.${request.url}.${bodyHash}`;
  const publicKey = await crypto.subtle.importKey(
    "spki",
    pemToArrayBuffer(publicKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    base64ToBytes(signature),
    new TextEncoder().encode(signedContent),
  );
}

/* ------------------------------------------------------------------ */
/* Payload helpers                                                     */
/* ------------------------------------------------------------------ */

function asRecord(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function firstUuid(...values: unknown[]): string | undefined {
  const candidate = firstString(...values);
  return candidate && UUID_RE.test(candidate) ? candidate : undefined;
}

/** Manus nests its business payload; check the common locations once. */
function readPayload(payload: Json) {
  const data = asRecord(payload.data);
  const metadata = asRecord(payload.metadata);
  const task = asRecord(payload.task);

  const eventId =
    firstString(payload.event_id, payload.eventId, payload.id, data.event_id, task.event_id) ??
    `${firstString(payload.task_id, data.task_id, task.id) ?? "manus"}:${Date.now()}`;
  const taskId = firstString(payload.task_id, data.task_id, task.id, payload.taskId);
  const eventType =
    firstString(payload.event_type, payload.eventType, payload.type, payload.event, data.event_type) ??
    "manus.event";
  const status = firstString(payload.status, data.status, task.status);
  const businessId = firstUuid(
    payload.business_id,
    data.business_id,
    metadata.business_id,
    asRecord(metadata.business).id,
    task.business_id,
  );
  const campaignId = firstUuid(payload.campaign_id, data.campaign_id, metadata.campaign_id);
  const result = asRecord(payload.result ?? data.result ?? task.output);
  const errorMessage = firstString(
    payload.error_message,
    data.error_message,
    asRecord(payload.error).message,
    task.error,
  );

  return { eventId, taskId, eventType, status, businessId, campaignId, result, errorMessage };
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !key) throw new Error("Supabase service credentials are not configured");

  const request = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${path} → ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : [];
  };

  return { request };
}

const TERMINAL_EVENT_HINTS = ["complet", "succeed", "finish", "fail", "error", "cancel"];

function mapJobStatus(eventType: string, status: string | undefined): string {
  const value = `${eventType} ${status ?? ""}`.toLowerCase();
  if (value.includes("fail") || value.includes("error")) return "failed";
  if (value.includes("cancel")) return "cancelled";
  if (value.includes("complet") || value.includes("succeed") || value.includes("finish")) return "completed";
  if (value.includes("start") || value.includes("run") || value.includes("progress")) return "running";
  return "queued";
}

async function persist(payload: Json) {
  const { eventId, taskId, eventType, status, businessId, campaignId, result, errorMessage } =
    readPayload(payload);
  const { request } = serviceClient();

  let jobId: string | null = null;
  let storedStatus = "received";
  let routingError: string | null = null;

  try {
    if (taskId) {
      const existing = await request(
        `marketing_orchestration_jobs?task_id=eq.${encodeURIComponent(taskId)}&select=id&limit=1`,
      );
      if (Array.isArray(existing) && existing.length > 0) jobId = existing[0].id as string;
    }

    if (!jobId && businessId) {
      const businesses = await request(
        `businesses?id=eq.${businessId}&select=id,owner_id&limit=1`,
      );
      const business = Array.isArray(businesses) ? businesses[0] : undefined;
      if (business) {
        const jobStatus = mapJobStatus(eventType, status);
        const created = await request("marketing_orchestration_jobs", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            business_id: businessId,
            created_by: business.owner_id,
            campaign_id: campaignId ?? null,
            task_id: taskId ?? null,
            status: jobStatus,
            request: payload,
            result: Object.keys(result).length > 0 ? result : null,
            error_message: errorMessage ?? null,
            started_at: jobStatus === "running" ? new Date().toISOString() : null,
            completed_at: ["completed", "failed", "cancelled"].includes(jobStatus)
              ? new Date().toISOString()
              : null,
          }),
        });
        jobId = Array.isArray(created) && created[0] ? (created[0].id as string) : null;
      } else {
        routingError = `Unknown business_id ${businessId}`;
      }
    } else if (!jobId) {
      routingError = "Payload has no business_id, so no job was created";
    }

    if (jobId) {
      const jobStatus = mapJobStatus(eventType, status);
      const patch: Json = { status: jobStatus, updated_at: new Date().toISOString() };
      if (Object.keys(result).length > 0) patch.result = result;
      if (errorMessage) patch.error_message = errorMessage;
      if (jobStatus === "running") patch.started_at = new Date().toISOString();
      if (["completed", "failed", "cancelled"].includes(jobStatus)) patch.completed_at = new Date().toISOString();
      await request(`marketing_orchestration_jobs?id=eq.${jobId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
    }

    storedStatus = routingError ? "unrouted" : jobId ? "processed" : "received";
  } catch (error) {
    storedStatus = "failed";
    routingError = error instanceof Error ? error.message : String(error);
    console.error("Manus persistence error", routingError);
  }

  const inserted = await request(
    "marketing_orchestration_events?on_conflict=event_id&select=id",
    {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({
        event_id: eventId,
        task_id: taskId ?? null,
        job_id: jobId,
        event_type: eventType,
        payload,
        status: storedStatus,
        error_message: routingError,
        processed_at: new Date().toISOString(),
      }),
    },
  );

  const terminalHint = TERMINAL_EVENT_HINTS.some((hint) =>
    `${eventType} ${status ?? ""}`.toLowerCase().includes(hint),
  );

  return {
    ok: storedStatus !== "failed",
    event_id: eventId,
    task_id: taskId ?? null,
    job_id: jobId,
    status: storedStatus,
    error: routingError,
    terminal: terminalHint,
    event_row: Array.isArray(inserted) && inserted[0] ? inserted[0].id : null,
  };
}

serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method === "GET") return response({ ok: true, verification: true });
  if (request.method !== "POST") return response({ error: "Method not allowed" }, 405);

  try {
    const rawBody = new Uint8Array(await request.arrayBuffer());
    const signature = request.headers.get("X-Webhook-Signature");
    const timestamp = request.headers.get("X-Webhook-Timestamp");

    // Manus sends an unsigned request when you press "Test". Acknowledge it
    // without processing a payload we cannot authenticate.
    if (!signature || !timestamp) {
      console.log("Unsigned Manus verification request received");
      return response({ ok: true, verification: true });
    }

    let signatureValid = false;
    try {
      signatureValid = await verifyManusSignature(request, rawBody);
    } catch (error) {
      console.error(
        "Manus signature check failed",
        error instanceof Error ? error.message : String(error),
      );
    }

    if (!signatureValid) {
      const publicKeyPem = Deno.env.get("MANUS_WEBHOOK_PUBLIC_KEY") ?? "";
      const keyIncomplete = !!publicKeyPem && !pemLooksComplete(publicKeyPem);
      console.warn("Rejected Manus delivery", {
        keyConfigured: publicKeyPem.length > 0,
        keyLength: publicKeyPem.length,
        keyIncomplete,
        apiKeyConfigured: !!manusApiKey(),
        keyHasHeader: publicKeyPem.includes("BEGIN PUBLIC KEY"),
        keyHasEscapedNewlines: publicKeyPem.includes("\\n"),
      });
      // A header-only key can never verify anything: say so instead of returning
      // a generic signature error that looks like a Manus-side problem.
      if (keyIncomplete) {
        return response({
          error: "Webhook public key is incomplete",
          code: "WEBHOOK_KEY_INCOMPLETE",
          hint: "Store the full PEM from GET /v2/webhook.publicKey, or set the Manus API key so the key is fetched automatically.",
          api_key_configured: !!manusApiKey(),
          key_endpoint_status: keyFetchStatus,
        }, 503);
      }
      return response({ error: "Invalid webhook signature" }, 401);
    }

    let payload: Json;
    try {
      payload = asRecord(JSON.parse(new TextDecoder().decode(rawBody)));
    } catch {
      return response({ error: "Invalid JSON payload" }, 400);
    }

    const outcome = await persist(payload);
    return response(outcome, outcome.ok ? 200 : 500);
  } catch (error) {
    console.error("Manus webhook error", error);
    return response({ error: "Internal server error" }, 500);
  }
});
