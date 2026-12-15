/**
 * Run Automation Edge Function
 *
 * Runs one automation workflow for the signed-in member's business.
 * Steps run in order and every run is recorded in workflow_executions.
 *
 * Supported step types:
 *  - send_notification : config { title, body }        -> in-app notification
 *  - add_tag           : config { tag } + customer_id  -> adds a tag to one customer
 *  - send_email        : config { to, subject, body }  -> sends email (needs RESEND_API_KEY)
 *
 * SECURITY:
 *  - JWT required.
 *  - Caller must be the business owner or an active team member.
 *  - All step config is validated and treated as plain text.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("APP_BASE_URL") ?? "*";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json(401, { error: "unauthorized" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: u, error: authError } = await userClient.auth.getUser();
  if (authError || !u?.user) return json(401, { error: "unauthorized" });
  const userId = u.user.id;

  const body = await req.json().catch(() => ({}));
  const workflowId = text(body?.workflow_id, 40);
  const customerIdRaw = text(body?.customer_id, 40);
  if (!UUID_RE.test(workflowId)) return json(400, { error: "invalid workflow_id" });
  const customerId = customerIdRaw && UUID_RE.test(customerIdRaw) ? customerIdRaw : null;

  const { data: workflow } = await svc
    .from("automation_workflows")
    .select("id, business_id, name, is_active, run_count, trigger_type, created_by")
    .eq("id", workflowId)
    .maybeSingle();
  if (!workflow) return json(404, { error: "workflow not found" });

  // Allowed: the business owner, or an active member of the business team.
  const { data: biz } = await svc
    .from("businesses")
    .select("owner_id")
    .eq("id", workflow.business_id)
    .maybeSingle();
  const isOwner = biz?.owner_id === userId;
  if (!isOwner) {
    const { data: member } = await svc
      .from("business_members")
      .select("id")
      .eq("business_id", workflow.business_id)
      .eq("user_id", userId)
      .eq("is_active", true)
      .maybeSingle();
    if (!member) return json(403, { error: "forbidden" });
  }

  const { data: steps } = await svc
    .from("workflow_steps")
    .select("id, step_order, step_type, name, config")
    .eq("workflow_id", workflowId)
    .order("step_order", { ascending: true });

  if (!steps || steps.length === 0) {
    return json(400, { error: "This automation has no steps yet. Add at least one step first." });
  }

  const { data: execution, error: execError } = await svc
    .from("workflow_executions")
    .insert({
      workflow_id: workflowId,
      customer_id: customerId,
      status: "running",
      current_step: 0,
      context: { trigger: "manual", started_by: userId },
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (execError || !execution) return json(500, { error: "could not start run" });

  const results: { step: string; ok: boolean; detail: string }[] = [];
  let failedMessage: string | null = null;
  let completedSteps = 0;

  for (const step of steps) {
    const cfg = (step.config ?? {}) as Record<string, unknown>;
    const label = step.name || step.step_type;
    try {
      if (step.step_type === "send_notification") {
        const title = text(cfg.title, 120) || `Automation: ${workflow.name}`;
        const message = text(cfg.body, 1000) || `The automation "${workflow.name}" ran.`;
        const { error } = await svc.from("notifications").insert({
          business_id: workflow.business_id,
          user_id: workflow.created_by ?? userId,
          type: "status_change",
          title,
          body: message,
          data: { workflow_id: workflowId, execution_id: execution.id },
        });
        if (error) throw new Error(error.message);
        results.push({ step: label, ok: true, detail: "notification created" });
      } else if (step.step_type === "add_tag") {
        const tag = text(cfg.tag, 40);
        if (!tag) throw new Error("Step has no tag set.");
        if (!customerId) throw new Error("Pick a customer to run this step on.");
        const { data: customer } = await svc
          .from("customers")
          .select("id, tags, business_id")
          .eq("id", customerId)
          .eq("business_id", workflow.business_id)
          .maybeSingle();
        if (!customer) throw new Error("Customer not found in this business.");
        const tags: string[] = Array.isArray(customer.tags) ? customer.tags : [];
        if (!tags.includes(tag)) {
          const { error } = await svc
            .from("customers")
            .update({ tags: [...tags, tag] })
            .eq("id", customerId)
            .eq("business_id", workflow.business_id);
          if (error) throw new Error(error.message);
        }
        results.push({ step: label, ok: true, detail: `tag "${tag}" added` });
      } else if (step.step_type === "send_email") {
        const resendKey = Deno.env.get("RESEND_API_KEY");
        if (!resendKey) throw new Error("Email is not set up yet. Add a Resend key to send email.");
        const to = text(cfg.to, 200);
        const subject = text(cfg.subject, 200) || `Message from ${workflow.name}`;
        const htmlBody = text(cfg.body, 4000) || `<p>${workflow.name}</p>`;
        if (!EMAIL_RE.test(to)) throw new Error("Step has no valid email address set.");
        const from = Deno.env.get("RESEND_FROM_EMAIL") ?? "SmartReach AI <onboarding@resend.dev>";
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [to], subject, html: htmlBody }),
        });
        if (!res.ok) throw new Error(`Email service answered ${res.status}.`);
        results.push({ step: label, ok: true, detail: "email sent" });
      } else {
        throw new Error(`Step type "${step.step_type}" is not supported.`);
      }
      completedSteps += 1;
    } catch (e) {
      failedMessage = `${label}: ${(e as Error).message}`;
      results.push({ step: label, ok: false, detail: (e as Error).message });
      break;
    }
  }

  const finishedAt = new Date().toISOString();
  await svc.from("workflow_executions").update({
    status: failedMessage ? "failed" : "completed",
    current_step: completedSteps,
    completed_at: finishedAt,
    error_message: failedMessage,
    context: { trigger: "manual", started_by: userId, results },
  }).eq("id", execution.id);

  await svc.from("automation_workflows").update({
    run_count: (workflow.run_count ?? 0) + 1,
    last_run_at: finishedAt,
  }).eq("id", workflowId);

  return json(failedMessage ? 502 : 200, {
    ok: !failedMessage,
    execution_id: execution.id,
    status: failedMessage ? "failed" : "completed",
    results,
    error: failedMessage ?? undefined,
  });
});
