/**
 * Generate Image Edge Function
 *
 * Makes one marketing picture from a text prompt using Pixazo (FLUX 3.1 Image).
 *
 * SECURITY:
 * - JWT authentication required
 * - Rate limited (10/min per user, 10/min per IP)
 * - Input validated with Zod; prompt length capped
 * - The provider key stays in the server secret PIXAZO_API_KEY and is never
 *   sent to the browser.
 * - Honest failures: when the provider account has no credit the caller gets a
 *   clear message, never an invented or placeholder picture.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import { verifyAuth } from "../_shared/auth.ts";
import { rateLimit } from "../_shared/rate-limiter.ts";
import { logError, logSecurityEvent, internalError } from "../_shared/errors.ts";
import { getCorsHeaders, secureResponse } from "../_shared/security-headers.ts";

/** Pixazo gateway endpoint for FLUX 3.1 Image (text-to-image). */
const PIXAZO_URL = "https://gateway.pixazo.ai/flux-3-1-image/v1/text-to-image";
/** How long to wait for a queued image before giving up (milliseconds). */
const MAX_WAIT_MS = 50_000;
const POLL_EVERY_MS = 2_000;

const GenerateImageSchema = z.object({
  prompt: z.string()
    .min(3, "Describe the picture in a few words")
    .max(1500, "Describe the picture in 1500 characters or fewer")
    .transform((v) => v.trim()),
  aspect_ratio: z.enum(["1:1", "4:5", "9:16", "16:9", "3:4", "4:3"]).optional().default("1:1"),
}).strict();

type PixazoImage = {
  request_id?: string;
  status?: string;
  error?: string | null;
  polling_url?: string;
  output?: { media_url?: string[]; media_type?: string };
};

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return secureResponse(JSON.stringify(body), status, headers);
}

function errorJson(code: string, message: string): { error: { code: string; message: string } } {
  return { error: { code, message } };
}

/** Pull the first image URL out of a Pixazo response, if it is ready. */
function readyImageUrl(payload: PixazoImage): string | null {
  const urls = payload.output?.media_url;
  if (Array.isArray(urls) && urls.length > 0 && typeof urls[0] === "string" && urls[0].startsWith("https://")) {
    return urls[0];
  }
  return null;
}

/** True when the provider says the account has no credit. */
function isNoCredit(status: number, text: string): boolean {
  return status === 402 || /insufficient +(balance|credit)|not +enough +balance/i.test(text);
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders("*", req.headers.get("Origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const auth = await verifyAuth(req, corsHeaders);
    if (auth.error) {
      logSecurityEvent("AUTH_FAILED", { endpoint: "generate-image" });
      return auth.error;
    }

    const limit = rateLimit(
      req,
      auth.user!.id,
      {
        keyPrefix: "generate-image",
        ipLimit: { windowMs: 60_000, maxRequests: 10 },
        userLimit: { windowMs: 60_000, maxRequests: 10 },
      },
      corsHeaders,
    );
    if (!limit.allowed) {
      logSecurityEvent("RATE_LIMITED", { endpoint: "generate-image", userId: auth.user!.id });
      return limit.response!;
    }

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json(errorJson("INVALID_JSON", "Invalid request body"), 400, { ...corsHeaders, ...limit.headers });
    }

    const parsed = GenerateImageSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.errors[0]?.message ?? "Check the prompt and try again.";
      return json(errorJson("VALIDATION_ERROR", first), 400, { ...corsHeaders, ...limit.headers });
    }
    const { prompt, aspect_ratio } = parsed.data;

    const apiKey = Deno.env.get("PIXAZO_API_KEY");
    if (!apiKey) {
      logError("generate-image missing key", new Error("PIXAZO_API_KEY is not set"));
      return json(
        errorJson("IMAGE_NOT_CONFIGURED", "Image generation is not set up yet. Ask the site owner to add the image service key."),
        503,
        { ...corsHeaders, ...limit.headers },
      );
    }

    // 1. Submit the prompt.
    let submit: Response;
    try {
      submit = await fetch(PIXAZO_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Ocp-Apim-Subscription-Key": apiKey,
        },
        body: JSON.stringify({ prompt, aspect_ratio, resolution: "1k", num_images: 1 }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      logError("generate-image provider unreachable", err);
      return json(
        errorJson("IMAGE_SERVICE_DOWN", "The image service did not answer. Please try again in a moment."),
        503,
        { ...corsHeaders, ...limit.headers },
      );
    }

    const submitText = await submit.text();
    if (isNoCredit(submit.status, submitText)) {
      logError("generate-image no credit", new Error("Pixazo account has no balance"), { status: submit.status });
      return json(
        errorJson("IMAGE_CREDIT_EMPTY", "The image service has no credit. Top up the image account, then try again."),
        402,
        { ...corsHeaders, ...limit.headers },
      );
    }
    if (submit.status === 401 || submit.status === 403) {
      logError("generate-image key refused", new Error("Pixazo refused the API key"), { status: submit.status });
      return json(
        errorJson("IMAGE_KEY_REJECTED", "The image service key was refused. Check the key and try again."),
        503,
        { ...corsHeaders, ...limit.headers },
      );
    }
    if (submit.status === 429) {
      return json(
        errorJson("IMAGE_BUSY", "The image service is busy right now. Please try again in a few seconds."),
        429,
        { ...corsHeaders, ...limit.headers },
      );
    }

    let payload: PixazoImage | null = null;
    try {
      payload = JSON.parse(submitText) as PixazoImage;
    } catch {
      payload = null;
    }

    if (!submit.ok && !payload) {
      logError("generate-image provider error", new Error(submitText.slice(0, 300)), { status: submit.status });
      return json(
        errorJson("IMAGE_FAILED", "The image service could not make the picture. Please try again."),
        502,
        { ...corsHeaders, ...limit.headers },
      );
    }

    // 2. If the picture is ready, return it. If it is queued, poll the
    //    status URL the provider gave us until it finishes or time runs out.
    let imageUrl = payload ? readyImageUrl(payload) : null;
    const pollingUrl = payload?.polling_url;
    const startedAt = Date.now();

    while (!imageUrl && pollingUrl && Date.now() - startedAt < MAX_WAIT_MS) {
      if (payload?.status === "ERROR" || payload?.status === "FAILED") {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
      try {
        const poll = await fetch(pollingUrl, {
          headers: { "Ocp-Apim-Subscription-Key": apiKey },
          signal: AbortSignal.timeout(20_000),
        });
        const pollText = await poll.text();
        if (isNoCredit(poll.status, pollText)) {
          return json(
            errorJson("IMAGE_CREDIT_EMPTY", "The image service has no credit. Top up the image account, then try again."),
            402,
            { ...corsHeaders, ...limit.headers },
          );
        }
        if (!poll.ok) break;
        payload = JSON.parse(pollText) as PixazoImage;
        imageUrl = readyImageUrl(payload);
        if (payload.status === "ERROR" || payload.status === "FAILED") break;
      } catch (err) {
        logError("generate-image poll error", err);
        break;
      }
    }

    if (!imageUrl) {
      const providerMessage = payload?.error ? String(payload.error).slice(0, 200) : "no image URL";
      logError("generate-image no picture", new Error(providerMessage), { status: payload?.status });
      return json(
        errorJson("IMAGE_FAILED", "The image service did not finish the picture. Please try again."),
        502,
        { ...corsHeaders, ...limit.headers },
      );
    }

    return json(
      { imageUrl, aspectRatio: aspect_ratio, model: "flux-3-1-image" },
      200,
      { ...corsHeaders, ...limit.headers },
    );
  } catch (error: unknown) {
    logError("generate-image function", error);
    return internalError(corsHeaders);
  }
});
