/**
 * USSD Gateway Edge Function — the offline channel.
 *
 * Works on any phone with no internet: a member dials the SmartReach shortcode
 * and gets a small text menu. Uses the standard USSD callback format used by
 * Africa's Talking and most Kenyan aggregators:
 *
 *   POST (form-encoded): sessionId, serviceCode, phoneNumber, text
 *   Response: text/plain starting with "CON " (keep session open) or "END " (close).
 *
 * `text` is the full chain of inputs so far, separated by "*". Because the menu
 * is derived from `text`, no session store is needed and any function instance
 * can serve any request (safe under high traffic).
 *
 * Menu:
 *   1. Wallet balance
 *   2. Top up wallet (M-Pesa STK push) -> KES 50 / 100 / 500 / 1000
 *   3. Recent activity (last 4 transactions)
 *   4. Today's payments (completed payments since midnight, Nairobi time)
 *   5. Help
 *
 * SECURITY:
 * - Callback is authenticated by a secret token in the URL
 *   (?token=USSD_CALLBACK_TOKEN), the same pattern as the M-Pesa callbacks.
 *   Fails closed if the secret is missing.
 * - No JWT (the telco/aggregator calls this endpoint).
 * - The phone that dialled owns the action: the wallet is resolved from the
 *   profile whose phone matches the caller's number.
 * - Top-ups are rate limited per phone (database-backed) and reuse the same
 *   pending transaction + STK push path as the app, so mpesa-callback credits
 *   the wallet exactly as it does for in-app deposits.
 * - Every session is logged to ussd_sessions (server-only table) for support.
 *
 * GOING LIVE: the function is ready. You still need a USSD shortcode from a
 * mobile network or aggregator (for example Africa's Talking). Point their
 * callback URL at:
 *   https://<project>.supabase.co/functions/v1/ussd?token=<USSD_CALLBACK_TOKEN>
 */

import { createServiceClient } from "../_shared/auth.ts";
import { loadMpesaConfig, normalizeKenyanPhone, stkPush } from "../_shared/mpesa-stk.ts";
import { rateLimit, sharedRateLimit } from "../_shared/rate-limiter.ts";
import { logError, logSecurityEvent } from "../_shared/errors.ts";

const MAIN_MENU = [
  "SmartReach AI",
  "1. Wallet balance",
  "2. Top up wallet",
  "3. Recent activity",
  "4. Today's payments",
  "5. Help",
].join("\n");

const TOPUP_MENU = [
  "Top up your wallet",
  "1. KES 50",
  "2. KES 100",
  "3. KES 500",
  "4. KES 1000",
  "0. Cancel",
].join("\n");

const TOPUP_AMOUNTS: Record<string, number> = { "1": 50, "2": 100, "3": 500, "4": 1000 };

const HELP_TEXT =
  "SmartReach AI\nCheck your wallet and top up here without internet.\nSupport: support@smartreach.ai\nNetwork charges may apply.";

function ussdResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function con(lines: string | string[]): Response {
  const text = Array.isArray(lines) ? lines.join("\n") : lines;
  return ussdResponse(`CON ${text}`);
}

function end(lines: string | string[]): Response {
  const text = Array.isArray(lines) ? lines.join("\n") : lines;
  return ussdResponse(`END ${text}`);
}

/** Constant-time compare so the shared token is not leaked by timing. */
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function kes(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  return `KES ${n.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Nairobi",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function typeLabel(type: string): string {
  const map: Record<string, string> = {
    deposit: "Deposit",
    payment: "Payment",
    withdrawal: "Withdrawal",
    refund: "Refund",
    transfer: "Transfer",
  };
  return map[type] ?? type;
}

function statusLabel(status: string): string {
  if (status === "completed") return "OK";
  if (status === "pending" || status === "processing") return "Pending";
  if (status === "cancelled") return "Cancelled";
  return "Failed";
}

function newReference(): string {
  return `US${Date.now().toString(36).toUpperCase().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
}

/** Midnight today in Nairobi (UTC+3), as a UTC Date. */
function nairobiMidnightUtc(): Date {
  const now = new Date();
  const eat = new Date(now.getTime() + 3 * 3600 * 1000);
  const eatMidnight = Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), eat.getUTCDate());
  return new Date(eatMidnight - 3 * 3600 * 1000);
}

interface Account {
  userId: string;
  businessId: string;
  walletId: string | null;
  balance: number;
}

/** Resolve the account that owns the phone number that dialled. */
async function resolveAccount(
  admin: ReturnType<typeof createServiceClient>,
  phone: string,
): Promise<Account | null> {
  const { data: profile } = await admin
    .from("profiles")
    .select("user_id")
    .in("phone", [`+${phone}`, phone])
    .limit(1)
    .maybeSingle();
  const userId = profile?.user_id as string | undefined;
  if (!userId) return null;

  // Active team membership first, then a business the user owns.
  const { data: membership } = await admin
    .from("business_members")
    .select("business_id")
    .eq("user_id", userId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  let businessId = membership?.business_id as string | undefined;

  if (!businessId) {
    const { data: owned } = await admin
      .from("businesses")
      .select("id")
      .eq("owner_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    businessId = owned?.id as string | undefined;
  }
  if (!businessId) return null;

  const { data: wallet } = await admin
    .from("wallets")
    .select("id, balance")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .maybeSingle();

  return {
    userId,
    businessId,
    walletId: (wallet?.id as string | undefined) ?? null,
    balance: Number(wallet?.balance ?? 0),
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return ussdResponse("END Method not allowed", 405);
  }

  const expectedToken = Deno.env.get("USSD_CALLBACK_TOKEN") ?? "";
  if (!expectedToken) {
    return ussdResponse("END USSD is not switched on yet.", 503);
  }
  const providedToken = new URL(req.url).searchParams.get("token") ?? "";
  if (!sameSecret(providedToken, expectedToken)) {
    logSecurityEvent("ussd_callback_rejected", { reason: "invalid_token" });
    return ussdResponse("END Unauthorized", 401);
  }

  // Coarse IP limit: an aggregator shares one or a few IPs.
  const ipCheck = rateLimit(req, null, {
    ipLimit: { windowMs: 60000, maxRequests: 300 },
    keyPrefix: "ussd",
  }, {});
  if (!ipCheck.allowed) return ussdResponse("END Busy, try again shortly.", 429);

  let sessionId = "";
  let serviceCode = "";
  let rawPhone = "";
  let inputText = "";

  try {
    const contentType = req.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => ({}) as Record<string, unknown>);
      sessionId = String(body.sessionId ?? "");
      serviceCode = String(body.serviceCode ?? "");
      rawPhone = String(body.phoneNumber ?? "");
      inputText = String(body.text ?? "");
    } else {
      // Africa's Talking and most aggregators send form-encoded fields.
      const form = await req.formData().catch(() => null);
      const textBody = form ? null : await req.text().catch(() => "");
      const params = form ? form : new URLSearchParams(textBody ?? "");
      sessionId = String(params.get("sessionId") ?? "");
      serviceCode = String(params.get("serviceCode") ?? "");
      rawPhone = String(params.get("phoneNumber") ?? "");
      inputText = String(params.get("text") ?? "");
    }

    if (!rawPhone) return end("Missing phone number.");

    const phone = normalizeKenyanPhone(rawPhone.replace(/^\+/, ""));
    if (!/^254[17]\d{8}$/.test(phone)) {
      return end("Use a valid Kenyan phone number.");
    }

    const admin = createServiceClient();
    const parts = inputText.trim() === ""
      ? []
      : inputText.trim().split("*").map((p) => p.trim());

    // Per-phone burst guard: 60 keys per minute is far above a human menu.
    const phoneBurst = await sharedRateLimit(admin, phone, {
      keyPrefix: "ussd-phone",
      userLimit: { windowMs: 60000, maxRequests: 60 },
    }, {}, req);
    if (!phoneBurst.allowed) {
      return end("Too many requests. Please wait a minute and dial again.");
    }

    let response: Response;

    if (parts.length === 0) {
      response = con(MAIN_MENU);
    } else if (parts[0] === "1") {
      const account = await resolveAccount(admin, phone);
      if (!account) {
        response = end("This number is not linked to a SmartReach account. Add it in Settings > Phone first.");
      } else {
        response = end(`Wallet balance: ${kes(account.balance)}\nUpdated: ${shortDate(new Date().toISOString())}`);
      }
    } else if (parts[0] === "2") {
      if (parts.length === 1) {
        response = con(TOPUP_MENU);
      } else if (parts[1] === "0") {
        response = end("Top-up cancelled. No money was taken.");
      } else {
        const amount = TOPUP_AMOUNTS[parts[1]];
        if (!amount) {
          response = end("Invalid choice. Dial again and pick 1-4.");
        } else {
          const account = await resolveAccount(admin, phone);
          if (!account) {
            response = end("This number is not linked to a SmartReach account. Add it in Settings > Phone first.");
          } else {
            // Database-backed limit: at most 5 top-up prompts per phone per hour.
            const topupLimit = await sharedRateLimit(admin, phone, {
              keyPrefix: "ussd-topup",
              userLimit: { windowMs: 3600000, maxRequests: 5 },
            }, {}, req);
            if (!topupLimit.allowed) {
              response = end("Too many top-up requests. Please try again later.");
            } else {
              const cfg = await loadMpesaConfig();
              if (!cfg) {
                response = end("M-Pesa is not available right now. Please try again later.");
              } else {
                // Reuse the caller's wallet, or create one like the in-app deposit does.
                let walletId = account.walletId;
                if (!walletId) {
                  const { data: created, error: walletErr } = await admin
                    .from("wallets")
                    .insert({ business_id: account.businessId, user_id: account.userId, balance: 0, currency: "KES" })
                    .select("id")
                    .single();
                  if (walletErr || !created) {
                    logError("ussd", walletErr, { step: "create_wallet" });
                    response = end("Could not prepare your wallet. Please try again later.");
                    return response;
                  }
                  walletId = created.id as string;
                }

                const reference = newReference();
                const { data: transaction, error: txError } = await admin
                  .from("transactions")
                  .insert({
                    business_id: account.businessId,
                    wallet_id: walletId,
                    user_id: account.userId,
                    type: "deposit",
                    amount,
                    currency: "KES",
                    status: "pending",
                    payment_method: "mpesa",
                    reference,
                    description: "Wallet top-up via USSD",
                    recipient_phone: `+${phone}`,
                    metadata: { initiated_at: new Date().toISOString(), channel: "ussd", sandbox: cfg.isSandbox },
                  })
                  .select("id, metadata")
                  .single();

                if (txError || !transaction) {
                  logError("ussd", txError, { step: "create_transaction" });
                  response = end("Could not start the top-up. Please try again later.");
                } else {
                  const stk = await stkPush(cfg, {
                    phone,
                    amount,
                    reference,
                    description: "SmartReach wallet top-up",
                  });

                  if (stk.ok && stk.checkoutRequestId) {
                    await admin.from("transactions").update({
                      external_reference: stk.checkoutRequestId,
                      metadata: {
                        ...(transaction.metadata as Record<string, unknown>),
                        merchant_request_id: stk.merchantRequestId,
                        checkout_request_id: stk.checkoutRequestId,
                      },
                    }).eq("id", transaction.id);

                    logSecurityEvent("ussd_topup_stk_initiated", {
                      transactionId: transaction.id, userId: account.userId, amount, sandbox: cfg.isSandbox,
                    });
                    response = end(
                      `Approve the M-Pesa prompt on this phone to top up ${kes(amount)}.\nYou will get an SMS when it is done.`,
                    );
                  } else {
                    await admin.from("transactions").update({
                      status: "failed",
                      metadata: {
                        ...(transaction.metadata as Record<string, unknown>),
                        error: stk.error,
                      },
                    }).eq("id", transaction.id);
                    logError("ussd", new Error(stk.error ?? "STK push failed"), { transactionId: transaction.id });
                    response = end("Could not send the M-Pesa prompt. Please try again later.");
                  }
                }
              }
            }
          }
        }
      }
    } else if (parts[0] === "3") {
      const account = await resolveAccount(admin, phone);
      if (!account) {
        response = end("This number is not linked to a SmartReach account. Add it in Settings > Phone first.");
      } else {
        const { data: txs } = await admin
          .from("transactions")
          .select("type, amount, status, created_at")
          .eq("business_id", account.businessId)
          .order("created_at", { ascending: false })
          .limit(4);
        if (!txs || txs.length === 0) {
          response = end("No activity yet.");
        } else {
          const lines = txs.map((t) =>
            `${typeLabel(t.type)} ${kes(t.amount)} ${statusLabel(t.status)} ${shortDate(t.created_at)}`
          );
          response = end(["Recent activity", ...lines]);
        }
      }
    } else if (parts[0] === "4") {
      const account = await resolveAccount(admin, phone);
      if (!account) {
        response = end("This number is not linked to a SmartReach account. Add it in Settings > Phone first.");
      } else {
        const since = nairobiMidnightUtc().toISOString();
        const { data: txs } = await admin
          .from("transactions")
          .select("amount")
          .eq("business_id", account.businessId)
          .eq("type", "payment")
          .eq("status", "completed")
          .gte("created_at", since);
        const total = (txs ?? []).reduce((sum, t) => sum + Number(t.amount ?? 0), 0);
        response = end(`Today's payments: ${kes(total)} from ${(txs ?? []).length} payment(s).`);
      }
    } else if (parts[0] === "5") {
      response = end(HELP_TEXT);
    } else {
      response = end("Invalid choice. Please dial again and pick 1-5.");
    }

    // Best-effort audit log; never fail the user's session because of it.
    try {
      await admin.from("ussd_sessions").insert({
        session_id: sessionId || null,
        phone,
        service_code: serviceCode || null,
        input_text: inputText.slice(0, 200),
        response: (await response.clone().text()).slice(0, 500),
      });
    } catch (logErr) {
      console.error("[USSD] session log failed", logErr);
    }

    return response;
  } catch (error) {
    logError("ussd", error, { fatal: true });
    return end("Something went wrong. Please try again.");
  }
});
