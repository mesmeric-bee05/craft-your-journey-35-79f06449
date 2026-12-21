/**
 * Generate Video Edge Function
 *
 * Makes a short marketing video clip (5 seconds) from a text prompt using
 * PixVerse. Video making is slow (usually 1 to 3 minutes), so this endpoint
 * has two actions:
 *   { action: "start", prompt, aspect_ratio, quality, duration } -> { videoId }
 *   { action: "status", videoId } -> { status: "pending" | "done" | "failed", videoUrl? }
 *
 * SECURITY:
 * - JWT authentication required
 * - Starting a clip is rate limited (3 per 10 min per user, 10 per 10 min per IP)
 * - Input validated with Zod; prompt length capped
 * - The provider key stays in the server secret PIXVERSE_API_KEY.
 * - Honest failures: when the provider account has no credit the caller gets a
 *   clear message, never a fake video.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import { verifyAuth } from "../_shared/auth.ts";
import { rateLimit } from "../_shared/rate-limiter.ts";
import { logError, logSecurityEvent, internalError } from "../_shared/errors.ts";
import { getCorsHeaders, secureResponse } from "../_shared/security-headers.ts";

const PIXVERSE_BASE = "https://app-api.pixverse.ai/openapi/v2/video";
/** Model and size chosen for fast, low-cost vertical clips. */
const VIDEO_MODEL = "v4.5";

const StartSchema = z.object({
  action: z.literal("start"),
  prompt: z.string()
    .min(3, "Describe the video in a few words")
    .max(1500, "Describe the video in 1500 characters or fewer")
    .transform((v) => v.trim()),
  aspect_ratio: z.enum(["9:16", "1:1", "16:9"]).optional().default("9:16"),
  quality: z.enum(["540p", "720p"]).optional().default("540p"),
  duration: z.union([z.literal(5), z.literal(8)]).optional().default(5),
}).strict();

const StatusSchema = z.object({
  action: z.literal("status"),
  videoId: z.union([
    z.string().regex(/^[0-9]{1,20}$/, "Invalid video id"),
    z.number().int().positive(),
  ]),
}).strict();

const RequestSchema = z.discriminatedUnion("action", [StartSchema, StatusSchema]);

type PixVerseReply = {
  ErrCode?: number;
  ErrMsg?: string;
  Resp?: Record<string, unknown> | null;
};

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return secureResponse(JSON.stringify(body), status, headers);
}

function errorJson(code: string, message: string) {
  return { error: { code, message } };
}

function isNoCredit(reply: PixVerseReply | null, text: string): boolean {
  const msg = `${reply?.ErrMsg ?? ""} ${text}`;
  return reply?.ErrCode === 500090 || /insufficient +(balance|credit)|top +up +your +credit/i.test(msg);
}

function pixverseHeaders(apiKey: string): Record<string, string> {
  return {
    "API-KEY": apiKey,
    // Every request needs a fresh trace id; reusing one blocks the task.
    "Ai-trace-id": crypto.randomUUID(),
    "Content-Type": "application/json",
  };
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders("*", req.headers.get("Origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await verifyAuth(req, corsHeaders);
    if (auth.error) {
      logSecurityEvent("AUTH_FAILED", { endpoint: "generate-video" });
      return auth.error;
    }

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json(errorJson("INVALID_JSON", "Invalid request body"), 400, corsHeaders);
    }

    const parsed = RequestSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.errors[0]?.message ?? "Check the request and try again.";
      return json(errorJson("VALIDATION_ERROR", first), 400, corsHeaders);
    }
    const data = parsed.data;

    // Status checks are cheap reads: no spending limit, only normal auth.
    if (data.action === "status") {
      const apiKey = Deno.env.get("PIXVERSE_API_KEY");
      if (!apiKey) {
        logError("generate-video missing key", new Error("PIXVERSE_API_KEY is not set"));
        return json(
          errorJson("VIDEO_NOT_CONFIGURED", "Video generation is not set up yet. Ask the site owner to add the video service key."),
          503,
          corsHeaders,
        );
      }

      try {
        const res = await fetch(`${PIXVERSE_BASE}/result/${encodeURIComponent(String(data.videoId))}`, {
          headers: pixverseHeaders(apiKey),
          signal: AbortSignal.timeout(20_000),
        });
        const text = await res.text();
        let reply: PixVerseReply | null = null;
        try {
          reply = JSON.parse(text) as PixVerseReply;
        } catch {
          reply = null;
        }
        if (!reply || (reply.ErrCode !== 0 && reply.ErrCode !== undefined)) {
          logError("generate-video status error", new Error(text.slice(0, 300)), { status: res.status });
          return json(
            errorJson("VIDEO_STATUS_FAILED", "Could not check the video right now. Please try again."),
            502,
            corsHeaders,
          );
        }
        const resp = reply.Resp ?? {};
        const statusNum = Number(resp.status);
        const url = typeof resp.url === "string" ? resp.url : "";
        if (statusNum === 1 && url.startsWith("https://")) {
          return json({ status: "done", videoUrl: url }, 200, corsHeaders);
        }
        if (statusNum === 5) {
          return json({ status: "pending" }, 200, corsHeaders);
        }
        if (statusNum === 7) {
          return json(
            errorJson("VIDEO_REJECTED", "The video service blocked this idea. Change the words and try again."),
            422,
            corsHeaders,
          );
        }
        return json(
          errorJson("VIDEO_FAILED", "The video service could not finish this clip. Please try again."),
          502,
          corsHeaders,
        );
      } catch (err) {
        logError("generate-video status unreachable", err);
        return json(
          errorJson("VIDEO_SERVICE_DOWN", "The video service did not answer. Please try again in a moment."),
          503,
          corsHeaders,
        );
      }
    }

    // Starting a clip spends credit, so it has a tight limit.
    const limit = rateLimit(
      req,
      auth.user!.id,
      {
        keyPrefix: "generate-video",
        ipLimit: { windowMs: 600_000, maxRequests: 10 },
        userLimit: { windowMs: 600_000, maxRequests: 3 },
      },
      corsHeaders,
    );
    if (!limit.allowed) {
      logSecurityEvent("RATE_LIMITED", { endpoint: "generate-video", userId: auth.user!.id });
      return limit.response!;
    }
    const headers = { ...corsHeaders, ...limit.headers };

    const apiKey = Deno.env.get("PIXVERSE_API_KEY");
    if (!apiKey) {
      logError("generate-video missing key", new Error("PIXVERSE_API_KEY is not set"));
      return json(
        errorJson("VIDEO_NOT_CONFIGURED", "Video generation is not set up yet. Ask the site owner to add the video service key."),
        503,
        headers,
      );
    }

    let res: Response;
    try {
      res = await fetch(`${PIXVERSE_BASE}/text/generate`, {
        method: "POST",
        headers: pixverseHeaders(apiKey),
        body: JSON.stringify({
          model: VIDEO_MODEL,
          prompt: data.prompt,
          duration: data.duration,
          quality: data.quality,
          aspect_ratio: data.aspect_ratio,
          motion_mode: "normal",
          water_mark: false,
          seed: 0,
        }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      logError("generate-video provider unreachable", err);
      return json(
        errorJson("VIDEO_SERVICE_DOWN", "The video service did not answer. Please try again in a moment."),
        503,
        headers,
      );
    }

    const text = await res.text();
    let reply: PixVerseReply | null = null;
    try {
      reply = JSON.parse(text) as PixVerseReply;
    } catch {
      reply = null;
    }

    if (isNoCredit(reply, text)) {
      logError("generate-video no credit", new Error("PixVerse account has no credits"), { status: res.status });
      return json(
        errorJson("VIDEO_CREDIT_EMPTY", "The video service has no credit. Top up the video account, then try again."),
        402,
        headers,
      );
    }
    if (reply?.ErrCode === 500044) {
      return json(
        errorJson("VIDEO_BUSY", "Another video is still being made. Wait a moment, then try again."),
        429,
        headers,
      );
    }
    if (!reply || reply.ErrCode !== 0) {
      logError("generate-video provider error", new Error(text.slice(0, 300)), { status: res.status, errCode: reply?.ErrCode });
      return json(
        errorJson("VIDEO_FAILED", "The video service could not start this clip. Please try again."),
        502,
        headers,
      );
    }

    const videoId = reply.Resp?.video_id;
    if (videoId === undefined || videoId === null) {
      logError("generate-video missing id", new Error("Provider returned no video_id"));
      return json(
        errorJson("VIDEO_FAILED", "The video service did not give a clip number. Please try again."),
        502,
        headers,
      );
    }

    return json({ status: "started", videoId }, 200, headers);
  } catch (error: unknown) {
    logError("generate-video function", error);
    return internalError(corsHeaders);
  }
});
