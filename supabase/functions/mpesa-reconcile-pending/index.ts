/**
 * M-Pesa deposit reconciler.
 *
 * Closes the gap where a pending deposit never gets its callback (lost
 * network, crashed callback, phone off). Every few minutes this asks Safaricom
 * directly (STK Push Query) for the final result of each pending deposit:
 *   - ResultCode 0            -> mark completed and credit the wallet once
 *   - any other result code   -> mark failed with the reason
 *   - still waiting           -> leave pending for the next run
 *   - no answer and older than 24 hours -> mark failed as expired
 *
 * Safe to run many times: the wallet credit uses the same atomic
 * pending -> completed claim as mpesa-callback, so a deposit can never be
 * credited twice.
 *
 * Auth (fail-closed): x-job-secret matching public.cron_job_secrets for
 * "mpesa-reconcile-pending". Called by pg_cron, or by an admin through
 * trigger-cron-job.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { isAuthorizedJobCall, unauthorizedJobResponse } from "../_shared/job-auth.ts";
import { loadMpesaConfig, stkQuery } from "../_shared/mpesa-stk.ts";

const JOB = "mpesa-reconcile-pending";
/** Wait this long after the STK push before asking Safaricom about it. */
const MIN_AGE_MS = 90_000;
/** Give up on a pending deposit with no answer after this long. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

const FAIL_REASONS: Record<number, string> = {
  1: "Insufficient balance",
  1001: "Another M-Pesa prompt is still open",
  1019: "The payment request expired",
  1025: "Safaricom could not send the phone prompt",
  1032: "Transaction cancelled by user",
  1037: "Timeout - no response from user",
  2001: "Wrong PIN entered",
  2028: "Safaricom could not send the phone prompt",
  9999: "Safaricom could not send the phone prompt",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

type TxRow = {
  id: string;
  wallet_id: string | null;
  business_id: string | null;
  user_id: string | null;
  amount: number | string;
  external_reference: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  if (!(await isAuthorizedJobCall(svc, req, JOB))) return unauthorizedJobResponse(corsHeaders);

  try {
    const cfg = await loadMpesaConfig();
    if (!cfg) return json({ ok: false, error: "mpesa_not_configured" }, 503);

    const now = Date.now();
    const oldest = new Date(now - MAX_AGE_MS).toISOString();
    const newest = new Date(now - MIN_AGE_MS).toISOString();

    const { data, error } = await svc
      .from("transactions")
      .select("id, wallet_id, business_id, user_id, amount, external_reference, metadata, created_at")
      .eq("type", "deposit")
      .eq("status", "pending")
      .eq("payment_method", "mpesa")
      .not("external_reference", "is", null)
      .gte("created_at", oldest)
      .lte("created_at", newest)
      .order("created_at", { ascending: true })
      .limit(50);
    if (error) throw error;

    const rows = (data ?? []) as unknown as TxRow[];
    let completed = 0;
    let failed = 0;
    let stillPending = 0;

    for (const tx of rows) {
      const meta = (tx.metadata ?? {}) as Record<string, unknown>;

      // Too old and still unconfirmed: close it honestly as failed.
      if (now - new Date(tx.created_at).getTime() > MAX_AGE_MS) {
        const upd = await svc
          .from("transactions")
          .update({
            status: "failed",
            metadata: {
              ...meta,
              error_reason: "M-Pesa did not confirm this request in time",
              failed_at: new Date().toISOString(),
              reconciled: true,
            },
          })
          .eq("id", tx.id)
          .eq("status", "pending");
        if (!upd.error) failed++;
        continue;
      }

      const result = await stkQuery(cfg, tx.external_reference!);
      if (!result.ok) {
        // Still waiting on the customer, or Safaricom did not answer: try again next run.
        console.log("[mpesa-reconcile-pending] no final result yet", {
          transactionId: tx.id,
          pending: result.pending ?? false,
          error: result.error ?? null,
        });
        stillPending++;
        continue;
      }

      if (result.resultCode === 0) {
        const newMeta = {
          ...meta,
          mpesa_result_code: 0,
          mpesa_result_desc: result.resultDesc ?? "Success",
          completed_at: new Date().toISOString(),
          reconciled: true,
        };
        // Atomic claim: only the caller that flips pending -> completed credits.
        const { data: claimed, error: claimError } = await svc
          .from("transactions")
          .update({ status: "completed", completed_at: new Date().toISOString(), metadata: newMeta })
          .eq("id", tx.id)
          .eq("status", "pending")
          .select("id");
        if (claimError) throw claimError;
        if (!claimed || claimed.length === 0) {
          stillPending++;
          continue;
        }
        completed++;

        if (tx.wallet_id) {
          const { data: wallet } = await svc.from("wallets").select("balance").eq("id", tx.wallet_id).single();
          if (wallet) {
            const { error: creditError } = await svc.rpc("wallet_credit", {
              p_wallet_id: tx.wallet_id,
              p_amount: Number(tx.amount),
            });
            if (creditError) {
              console.error("[mpesa-reconcile-pending] wallet_credit failed", creditError, { transactionId: tx.id });
            }
          }
        }

        if (tx.business_id && tx.user_id) {
          await svc.from("notifications").insert({
            business_id: tx.business_id,
            user_id: tx.user_id,
            type: "status_change",
            title: "Payment Received",
            body: `KES ${Number(tx.amount).toLocaleString()} payment received via M-Pesa`,
            data: { transaction_id: tx.id, amount: tx.amount, reconciled: true },
          }).then(() => {}, () => {});
        }
        continue;
      }

      // Definitive failure from Safaricom.
      const code = result.resultCode as number;
      const upd = await svc
        .from("transactions")
        .update({
          status: "failed",
          metadata: {
            ...meta,
            mpesa_result_code: code,
            mpesa_result_desc: result.resultDesc ?? "",
            error_reason: FAIL_REASONS[code] ?? result.resultDesc ?? "M-Pesa request failed",
            failed_at: new Date().toISOString(),
            reconciled: true,
          },
        })
        .eq("id", tx.id)
        .eq("status", "pending");
      if (!upd.error) failed++;
    }

    return json({
      ok: true,
      checked: rows.length,
      completed,
      failed,
      still_pending: stillPending,
    });
  } catch (err) {
    console.error("[mpesa-reconcile-pending] error", err);
    return json({ ok: false, error: err instanceof Error ? err.message : "Unexpected error" }, 500);
  }
});
