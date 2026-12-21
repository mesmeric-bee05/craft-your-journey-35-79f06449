/**
 * Shared M-Pesa (Daraja) helpers used by STK-push style flows.
 *
 * Environment selection:
 * - MPESA_ENV = "production" selects the live Daraja API; anything else
 *   (including "sandbox" or unset) selects the sandbox.
 * - MPESA_SANDBOX = "false" is still honoured for backwards compatibility
 *   and always wins when set.
 */
export function mpesaEnv(): { isSandbox: boolean; baseUrl: string } {
  const sandboxFlag = Deno.env.get("MPESA_SANDBOX");
  const envName = (Deno.env.get("MPESA_ENV") ?? "").trim().toLowerCase();
  const isSandbox =
    sandboxFlag != null && sandboxFlag !== ""
      ? sandboxFlag !== "false"
      : envName !== "production";
  return {
    isSandbox,
    baseUrl: isSandbox ? "https://sandbox.safaricom.co.ke" : "https://api.safaricom.co.ke",
  };
}

/**
 * Payment type for STK prompts. The business uses a Paybill, so
 * CustomerPayBillOnline is the default; set MPESA_TRANSACTION_TYPE=till
 * (with optional MPESA_TILL_NUMBER) only if switching to Buy Goods.
 */
export function mpesaTransactionMode(): {
  type: "CustomerPayBillOnline" | "CustomerBuyGoodsOnline";
  partyB: (shortcode: string) => string;
} {
  const t = (Deno.env.get("MPESA_TRANSACTION_TYPE") ?? "").trim().toLowerCase();
  if (t === "till" || t === "buygoods" || t === "customerbuygoodsonline") {
    const till = Deno.env.get("MPESA_TILL_NUMBER");
    return { type: "CustomerBuyGoodsOnline", partyB: (sc) => till || sc };
  }
  return { type: "CustomerPayBillOnline", partyB: (sc) => sc };
}

export interface MpesaConfig {
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  shortcode: string;
  baseUrl: string;
  isSandbox: boolean;
  /** "env" when the project secrets are used, "vault" for in-app saved keys. */
  source?: "env" | "vault";
  transactionType?: "paybill" | "till";
  tillNumber?: string | null;
}

/** Returns the M-Pesa credentials or null when the environment is not configured. */
export function getMpesaConfig(): MpesaConfig | null {
  const consumerKey = Deno.env.get("MPESA_CONSUMER_KEY");
  const consumerSecret = Deno.env.get("MPESA_CONSUMER_SECRET");
  const passkey = Deno.env.get("MPESA_PASSKEY");
  const shortcode = Deno.env.get("MPESA_SHORTCODE");
  if (!consumerKey || !consumerSecret || !passkey || !shortcode) return null;
  const { isSandbox, baseUrl } = mpesaEnv();
  return { consumerKey, consumerSecret, passkey, shortcode, baseUrl, isSandbox, source: "env" };
}

/**
 * Resolves the M-Pesa credentials.
 *
 * The keys an admin saved in the app (encrypted in Supabase Vault) win over
 * project secrets. This stops an old project secret from silently overriding
 * newer keys that were saved and checked against Safaricom. Project secrets are
 * used only when no saved keys exist. Returns null when neither is configured.
 */
export async function loadMpesaConfig(): Promise<MpesaConfig | null> {
  const fromVault = await loadVaultMpesaConfig();
  if (fromVault) return fromVault;
  return getMpesaConfig();
}

async function loadVaultMpesaConfig(): Promise<MpesaConfig | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;

  try {
    const res = await fetch(`${url}/rest/v1/rpc/get_mpesa_credentials`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (!res.ok) return null;
    const stored = await res.json().catch(() => null);
    if (
      !stored?.consumer_key || !stored?.consumer_secret ||
      !stored?.passkey || !stored?.shortcode
    ) return null;

    const isSandbox = stored.mode !== "live";
    return {
      consumerKey: String(stored.consumer_key),
      consumerSecret: String(stored.consumer_secret),
      passkey: String(stored.passkey),
      shortcode: String(stored.shortcode),
      baseUrl: isSandbox ? "https://sandbox.safaricom.co.ke" : "https://api.safaricom.co.ke",
      isSandbox,
      source: "vault",
      transactionType: stored.transaction_type === "till" ? "till" : "paybill",
      tillNumber: stored.till_number ?? null,
    };
  } catch {
    return null;
  }
}

export function normalizeKenyanPhone(phone: string): string {
  const cleaned = phone.replace(/\s+/g, "");
  if (cleaned.startsWith("+254")) return cleaned.substring(1);
  if (cleaned.startsWith("254")) return cleaned;
  if (cleaned.startsWith("0")) return "254" + cleaned.substring(1);
  return "254" + cleaned;
}

export function stkTimestamp(): string {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

export async function getMpesaAccessToken(cfg: MpesaConfig): Promise<string> {
  const auth = btoa(`${cfg.consumerKey}:${cfg.consumerSecret}`);
  const res = await fetch(`${cfg.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    method: "GET",
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!res.ok) throw new Error(`M-Pesa auth failed (${res.status})`);
  const data = await res.json();
  return data.access_token as string;
}

export interface StkPushArgs {
  phone: string;
  amount: number;
  reference: string;
  description?: string;
}

export interface StkPushResult {
  ok: boolean;
  checkoutRequestId?: string;
  merchantRequestId?: string;
  customerMessage?: string;
  error?: string;
}

/** Initiates an STK push against Daraja using the shared credentials. */
export async function stkPush(cfg: MpesaConfig, args: StkPushArgs): Promise<StkPushResult> {
  const { callbackUrlFor, withCallbackToken } = await import("./callback-auth.ts");
  const timestamp = stkTimestamp();
  const password = btoa(`${cfg.shortcode}${cfg.passkey}${timestamp}`);
  const accessToken = await getMpesaAccessToken(cfg);
  const phone = normalizeKenyanPhone(args.phone);
  const envMode = mpesaTransactionMode();
  // Keys saved in the app carry their own payment type, so a Till works even
  // when the project-wide secrets describe a Paybill.
  const type = cfg.transactionType === "till"
    ? "CustomerBuyGoodsOnline"
    : cfg.transactionType === "paybill"
      ? "CustomerPayBillOnline"
      : envMode.type;
  const partyB = type === "CustomerBuyGoodsOnline"
    ? (cfg.tillNumber || cfg.shortcode)
    : cfg.shortcode;

  const callBackURL =
    withCallbackToken(Deno.env.get("MPESA_CALLBACK_URL") ?? "") ??
    callbackUrlFor("mpesa-callback");

  const res = await fetch(`${cfg.baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: cfg.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: type,
      Amount: Math.round(args.amount),
      PartyA: phone,
      PartyB: partyB,
      PhoneNumber: phone,
      CallBackURL: callBackURL,
      AccountReference: args.reference.slice(0, 12),
      TransactionDesc: (args.description ?? "Payment").slice(0, 100),
    }),
  });

  const result = await res.json().catch(() => ({}) as Record<string, unknown>);

  if (result.ResponseCode === "0") {
    return {
      ok: true,
      checkoutRequestId: result.CheckoutRequestID,
      merchantRequestId: result.MerchantRequestID,
      customerMessage: result.CustomerMessage,
    };
  }
  return {
    ok: false,
    error: result.errorMessage ?? result.ResponseDescription ?? `STK push failed (${res.status})`,
  };
}

export interface StkQueryResult {
  /** True when Safaricom gave a final result code for the request. */
  ok: boolean;
  resultCode?: number;
  resultDesc?: string;
  /** True while the prompt is still waiting for the customer. */
  pending?: boolean;
  error?: string;
}

/** Asks Safaricom for the final result of an STK push started earlier. */
export async function stkQuery(cfg: MpesaConfig, checkoutRequestId: string): Promise<StkQueryResult> {
  try {
    const timestamp = stkTimestamp();
    const password = btoa(`${cfg.shortcode}${cfg.passkey}${timestamp}`);
    const accessToken = await getMpesaAccessToken(cfg);
    const res = await fetch(`${cfg.baseUrl}/mpesa/stkpushquery/v1/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        BusinessShortCode: cfg.shortcode,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const msg = String(body.errorMessage ?? body.ResponseDescription ?? body.ResultDesc ?? `stk query failed (${res.status})`);
    // Safaricom answers with an errorMessage while the prompt is still live.
    if (/being processed|still processing|in progress/i.test(msg) && body.ResultCode === undefined) {
      return { ok: false, pending: true };
    }
    const rawCode = body.ResultCode ?? body.errorCode;
    if (rawCode !== undefined && rawCode !== null) {
      return {
        ok: true,
        resultCode: Number(rawCode),
        resultDesc: body.ResultDesc !== undefined ? String(body.ResultDesc) : msg,
      };
    }
    return { ok: false, error: msg };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "stk query error" };
  }
}
