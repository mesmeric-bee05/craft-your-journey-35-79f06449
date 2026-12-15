/**
 * Generate Content Edge Function
 * 
 * Generates AI-powered marketing content for African SMEs
 * 
 * SECURITY:
 * - JWT authentication required
 * - Rate limited (20/min per IP, 50/min per user)
 * - Input validation with Zod
 * - Sanitized error responses
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { verifyAuth } from "../_shared/auth.ts";
import { rateLimit, DEFAULT_LIMITS } from "../_shared/rate-limiter.ts";
import { 
  GenerateContentSchema, 
  validateInput, 
  parseJsonBody 
} from "../_shared/validators.ts";
import { logError, logSecurityEvent, internalError } from "../_shared/errors.ts";
import { getCorsHeaders, secureResponse } from "../_shared/security-headers.ts";
import { createChatCompletion } from "../_shared/ai-provider.ts";

serve(async (req) => {
  const corsHeaders = getCorsHeaders('*', req.headers.get('Origin'));

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // SECURITY: Verify JWT authentication
    const auth = await verifyAuth(req, corsHeaders);
    if (auth.error) {
      logSecurityEvent('AUTH_FAILED', { endpoint: 'generate-content' });
      return auth.error;
    }

    // SECURITY: Apply rate limiting
    const rateLimitResult = rateLimit(
      req,
      auth.user!.id,
      { ...DEFAULT_LIMITS.ai, keyPrefix: 'generate-content' },
      corsHeaders
    );
    
    if (!rateLimitResult.allowed) {
      logSecurityEvent('RATE_LIMITED', { 
        endpoint: 'generate-content', 
        userId: auth.user!.id 
      });
      return rateLimitResult.response!;
    }

    // SECURITY: Parse and validate input
    const { data: body, error: parseError } = await parseJsonBody(req, corsHeaders);
    if (parseError) return parseError;

    const validation = validateInput(GenerateContentSchema, body, corsHeaders);
    if (!validation.success) return validation.error!;

    const { prompt, contentType, language, tone, platform } = validation.data!;

    // Build the system prompt based on content type
    let systemPrompt = `You are a professional marketing content writer for Kenyan SMEs (small and medium businesses). `;
    
    switch (contentType) {
      case 'caption':
        systemPrompt += `Write engaging social media captions that resonate with African audiences. Be culturally aware and use appropriate local references when relevant.`;
        break;
      case 'description':
        systemPrompt += `Write compelling product or service descriptions that highlight value propositions for African markets.`;
        break;
      case 'email':
        systemPrompt += `Write professional marketing emails suitable for business communication in Africa. Include subject line and body.`;
        break;
      case 'sms':
        systemPrompt += `Write concise SMS marketing messages (max 160 characters). Be direct and include a clear call-to-action.`;
        break;
      case 'blog':
        systemPrompt += `Write informative blog posts that provide value to African business audiences.`;
        break;
      case 'ad_copy':
        systemPrompt += `Write persuasive advertising copy for digital campaigns targeting African consumers.`;
        break;
      case 'hashtags':
        systemPrompt += `Generate relevant hashtags for social media posts. Include a mix of popular and niche hashtags relevant to African markets.`;
        break;
      default:
        systemPrompt += `Write professional marketing content suitable for African businesses.`;
    }

    // SECURITY: tone/platform values are never interpolated into the prompt.
    // Caller-selected values map to fixed, server-owned instruction strings.
    const TONE_INSTRUCTIONS: Record<string, string> = {
      professional: 'Use a professional, confident tone.',
      casual: 'Use a relaxed, conversational tone.',
      friendly: 'Use a warm, friendly tone.',
      formal: 'Use a formal, respectful tone.',
      humorous: 'Use a light, humorous tone that stays respectful.',
      urgent: 'Use an urgent, action-driving tone.',
    };
    systemPrompt += ` ${TONE_INSTRUCTIONS[tone ?? 'professional'] ?? TONE_INSTRUCTIONS.professional}`;

    // Language and register. Fixed server-owned strings only; the caller's
    // language token selects one register, it is never copied into the prompt.
    const REGISTER_INSTRUCTIONS: Record<string, string> = {
      en: 'Write in clear, professional Kenyan English. Short sentences, no slang. Use KES for money and Kenyan places and brands (M-Pesa, till, paybill, Nairobi, Nakuru).',
      sw: 'Write in Kiswahili sanifu (standard Kenyan business Swahili). Use Kenyan business terms (biashara, malipo ya M-Pesa, bei ya rejareja, huduma). Do not mix in English words that have a natural Swahili equivalent.',
      sheng: 'Write in natural Nairobi Sheng: a relaxed street register mixing Swahili and English, the way an SME owner talks to young customers (for example "sasa", "doh", "poa", "buda"). Keep it warm and respectful. Do not use Sheng that insults or excludes anyone.',
      kenglish: 'Write in Kenglish: natural English and Swahili code-switching, the way Nairobi SME owners actually speak (for example "Funds zinaingia M-Pesa yako leo"). Keep the English parts simple and the Swahili parts accurate.',
    };
    systemPrompt += ` ${REGISTER_INSTRUCTIONS[language] ?? REGISTER_INSTRUCTIONS.en}`;
    systemPrompt += ` Write the whole message in the selected register only. Do not switch to another language, except for the kenglish register, which mixes English and Swahili on purpose.`;
    systemPrompt += ` Kenyan SME context: use KES or "shillings" for money, Kenyan date style (for example 12/12), and local customer habits (WhatsApp orders, M-Pesa payments, boda deliveries, soko and estate names).`;
    systemPrompt += ` Never invent facts. Do not make up prices, phone numbers, addresses, offers or statistics that the user did not give. If a detail is missing, leave a clearly marked placeholder in square brackets in the same language as the register, for example [add price] or [add phone number] in English, and [weka bei] or [weka namba ya simu] in Swahili.`;

    // Add platform-specific instructions (fixed strings only)
    const PLATFORM_INSTRUCTIONS: Record<string, string> = {
      whatsapp: 'Optimize for WhatsApp: short lines, easy to forward, works without images.',
      instagram: 'Optimize for Instagram: visual-first copy with emoji and tight hooks.',
      facebook: 'Optimize for Facebook: conversational copy that invites comments and shares.',
      tiktok: 'Optimize for TikTok: punchy, trend-aware copy for short video captions.',
      twitter: 'Optimize for Twitter/X: concise copy that fits the character limit.',
      email: 'Optimize for email: clear subject line and scannable body.',
    };
    if (platform) {
      systemPrompt += ` ${PLATFORM_INSTRUCTIONS[platform] ?? 'Optimize for the selected platform.'}`;
    }

    const request = {
      // The lite model answers these short marketing texts noticeably faster and is
      // far less likely to be busy than the full flash model; the provider adapter
      // still falls back to the larger models when the lite pool is unavailable.
      model: 'google/gemini-2.5-flash-lite',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ] as { role: 'system' | 'user'; content: string }[],
      // Long-form copy needs room; everything else is short, and a smaller budget
      // is returned by the model sooner, so screens stop waiting.
      max_tokens: contentType === 'blog' ? 1200 : 600,
      temperature: 0.7,
    };

    let response = await createChatCompletion(request);

    // Google answers "high demand" (503) and quota (429) in short spikes that
    // clear within a second; one retry keeps a caption from failing outright.
    if (!response.ok && (response.status === 429 || response.status === 503)) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      response = await createChatCompletion(request);
    }

    if (!response.ok) {
      const errorData = await response.text();
      logError('AI provider error', new Error(errorData.slice(0, 500)), { status: response.status });
      // Busy or rate-limited is temporary, not a broken request: say so instead of
      // showing the user a generic "something went wrong".
      if (response.status === 429 || response.status === 503) {
        return secureResponse(
          JSON.stringify({
            error: {
              code: 'AI_BUSY',
              message: 'The writing service is busy right now. Please try again in a few seconds.',
            },
          }),
          503,
          { ...corsHeaders, ...rateLimitResult.headers },
        );
      }
      throw new Error(`AI provider error: ${response.status}`);
    }

    const data = await response.json();
    const generatedContent = data.choices?.[0]?.message?.content;
    const tokensUsed = data.usage?.total_tokens || 0;

    return secureResponse(
      JSON.stringify({ 
        content: generatedContent,
        tokensUsed,
      }),
      200,
      { ...corsHeaders, ...rateLimitResult.headers }
    );

  } catch (error: unknown) {
    logError('generate-content function', error);
    return internalError(corsHeaders);
  }
});
