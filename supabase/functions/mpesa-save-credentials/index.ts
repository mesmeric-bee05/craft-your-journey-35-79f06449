/**
 * Admin-only save of LIVE Safaricom Daraja credentials typed into the app.
 *
 * - Requires a signed-in admin; rate limited (10 saves/hour per admin).
 * - Verifies the keys against Safaricom's live OAuth endpoint before saving,
 *   so a typo can never replace working keys.
 * - Values are written once to Supabase Vault through an admin-only database
 *   function; they are never logged and never returned to the browser.
 * - The M-Pesa functions fall back to these keys when the project secrets are
 *   not set (see `loadMpesaConfig`).
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";
import { requireAdmin } from "../_shared/admin-auth.ts";
import { getCorsHeaders, secureResponse } from "../_shared/security-headers.ts";

const Body = z.object({
  consumer_key: z.string().trim().min(10).max(200),
  consumer_secret: z.string().trim().min(10).max(200),
  passkey: z.string().trim().min(20).max(200),
  shortcode: z.string().trim().regex(/^\d{5,7}$/, "Paybill/Till number must be 5–7 digits"),
  mode: z.enum(["live", "test"]).default("live"),
  transaction_type: z.enum(["paybill", "till"]).default("paybill"),
  till_number: z.string().trim().regex(/^\d{5,7}$/).optional(),
});

const SANDBOX_SHORTCODES = new Set(["174379", "600000", "600977", "600980"]);

Deno.serve(async (req) => {
  const cors = getCorsHeaders("*");
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return secureResponse(JSON.stringify({ error: "POST only" }), 405, cors);

  const admin = await requireAdmin(req);
  if (!admin) return secureResponse(JSON.stringify({ error: "Admins only" }), 403, cors);

  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization")! } },
  });

  const { error: rl } = await userClient.rpc("check_and_record_admin_action", {
    p_action: "mpesa.save_credentials", p_max_per_hour: 10,
  });
  if (rl) {
    return secureResponse(JSON.stringify({ error: "Too many saves — try again in an hour." }), 429, cors);
  }

  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return secureResponse(
      JSON.stringify({ error: "invalid_input", fields: parsed.error.flatten().fieldErrors }),
      400, cors,
    );
  }
  const { consumer_key, consumer_secret, passkey, shortcode, mode, transaction_type, till_number } = parsed.data;

  if (transaction_type === "till" && !till_number) {
    return secureResponse(JSON.stringify({ error: "A Till (Buy Goods) setup needs the Till number." }), 400, cors);
  }
  if (mode === "live" && SANDBOX_SHORTCODES.has(shortcode)) {
    return secureResponse(
      JSON.stringify({ error: "That is a Safaricom test shortcode. Use your real Paybill/Till number for live mode." }),
      400, cors,
    );
  }

  // Ask Safaricom before storing anything: a rejected key must not overwrite a
  // working configuration.
  const baseUrl = mode === "live" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
  let accepted = false;
  let safaricomStatus: number | null = null;
  try {
    const res = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${btoa(`${consumer_key}:${consumer_secret}`)}` },
    });
    safaricomStatus = res.status;
    const body = await res.json().catch(() => ({}));
    accepted = res.ok && typeof body?.access_token === "string";
  } catch {
    accepted = false;
  }

  if (!accepted) {
    await userClient.rpc("log_security_event", {
      p_action: "mpesa.save_credentials_rejected",
      p_entity_type: "mpesa_credentials",
      p_entity_id: null,
      p_metadata: { mode, safaricom_status: safaricomStatus, shortcode_last3: shortcode.slice(-3) },
    });
    return secureResponse(
      JSON.stringify({ saved: false, error: "Safaricom did not accept these keys.", safaricom_status: safaricomStatus }),
      400, cors,
    );
  }

  const serviceClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await serviceClient.rpc("admin_save_mpesa_credentials", {
    p_consumer_key: consumer_key,
    p_consumer_secret: consumer_secret,
    p_passkey: passkey,
    p_shortcode: shortcode,
    p_mode: mode,
    p_transaction_type: transaction_type,
    p_till_number: till_number ?? null,
    p_updated_by: admin.userId,
  });

  if (error) {
    console.error("Failed to save M-Pesa credentials", error.message);
    return secureResponse(JSON.stringify({ saved: false, error: "Could not save the keys." }), 500, cors);
  }

  return secureResponse(JSON.stringify({ saved: true, ...(data as Record<string, unknown>) }), 200, cors);
});
