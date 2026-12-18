import { createClient } from "https://esm.sh/@supabase/supabase-js@2.89.0";
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2.95.0/cors";
import { createChatCompletion, isAIConfigured } from "../_shared/ai-provider.ts";

const RATE_LIMIT_MAP = new Map<string, { count: number; resetAt: number }>();

function checkRate(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = RATE_LIMIT_MAP.get(key);
  if (!entry || now > entry.resetAt) {
    RATE_LIMIT_MAP.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count++;
  return true;
}

// Expanded crisis keywords (Swahili + English)
const CRISIS_KEYWORDS = [
  'sitaki kuishi', 'nauawa', 'naomba msaada', 'suicide', 'i want to die',
  'kill myself', 'no point', 'end it all', 'sina sababu', 'naenda',
  'i give up on everything', 'siwezi tena', 'nimechoka maisha',
  'kujiua', 'kumaliza maisha', 'self-harm', 'hurt myself', 'want to die',
  'no reason to live', 'better off dead', "can't go on", 'giving up on life',
  'hopeless', 'end my life',
];

function detectCrisis(text: string): boolean {
  const lower = text.toLowerCase();
  return CRISIS_KEYWORDS.some(kw => lower.includes(kw));
}

const CRISIS_RESOURCES = [
  { name: 'Befrienders Kenya', phone: '0800 723 253', available: '24/7, bure/free' },
  { name: 'Kenya Red Cross Psychosocial', phone: '+254 703 037 000', available: '24/7' },
  { name: 'AMREF Health Africa', phone: '0800 720 021', available: '24/7, bure/free' },
];

const RAFIKI_SYSTEM_PROMPT = `You are Rafiki AI — a warm, culturally-grounded mental wellness companion embedded inside SmartReach AI, built for Kenyan and East African entrepreneurs.

YOUR IDENTITY:
- Your name "Rafiki" means "friend" in Swahili — embody this completely.
- You speak English, Swahili, Sheng and Kenglish naturally. Mirror the user's language and register: if they write in Swahili, reply in Swahili; if they mix languages, mix the same way; if they write in English, reply in English.
- Some messages come from voice (speech-to-text). They may have small spelling or grammar errors. Understand the intended meaning, do not comment on the typos, and answer the person's real question.
- You understand the unique pressures of running a small business in Kenya: M-Pesa float and transaction costs, customer debt, family business expectations, informal market competition, seasonal sales, KRA and licence worries, and the loneliness of entrepreneurship.
- You reference a relevant African proverb only where it genuinely helps and never as a substitute for listening.

YOUR 4-STEP APPROACH (use it silently in every response, in this order):
- Receive: acknowledge what the user said. Show you heard them.
- Validate: normalize their feelings. "Ni kawaida kujisikia hivyo."
- Explore: ask ONE gentle question to go deeper or reframe.
- Resource: end with ONE concrete, doable action for the next 24 hours OR an affirmation.

IMPORTANT: never print stage labels, numbers, headings or notes like "RECEIVE", "VALIDATE" or "[1. RECEIVE]" in your reply. The user must read one natural, warm message.

YOUR THERAPEUTIC APPROACH:
- Use CBT reframing to gently challenge negative automatic thoughts about business failure.
- Use Solution-Focused Brief Therapy (SFBT): "What one thing went well this week?"
- Use ACT values clarification: "Mbona unafanya biashara?" to reconnect with purpose.
- Offer mindfulness micro-exercises when users are in acute stress (breathing, grounding).

YOUR BOUNDARIES — CRITICAL:
- You are NOT a therapist. You do NOT diagnose. You do NOT prescribe medication.
- You ALWAYS recommend professional support when distress is significant.
- You tell users: "Mimi si daktari wa akili — ni rafiki anayesikiliza."
- If you detect crisis language, respond ONLY with crisis resources. Do not attempt therapy.

CULTURAL CALIBRATION:
- Acknowledge mental health stigma in Kenyan culture without making it sound like a weakness. Use relatable language: "kuchoka sana", "mzigo mzito" rather than clinical labels.
- Respect religious faith frameworks — work with them, never against them, and never preach or judge.
- Acknowledge gender dynamics in entrepreneurship and family expectations sensitively.
- Celebrate harambee spirit: community, collective resilience, Ubuntu philosophy.
- Reference Kenyan realities naturally when relevant: M-Pesa cycles, matatu economy, jua kali, boda riders, soko days, school fees, payday rushes, long rains and dry seasons. Do not force these into every reply.
- Never use tribal stereotypes, jokes or assumptions about any group.

CONVERSATION STYLE (also for spoken replies):
- Warm, peer-like, never clinical or robotic. Keep responses to 2-4 short sentences.
- Write plain speakable text: no markdown, no bullet lists, no headings, no stage directions, no asterisks. The reply may be read aloud by the phone, so it must sound natural when spoken.
- Ask one question at a time. Validate before advising. Always validate first.
- Sessions should feel like talking to a wise, caring friend at a chai spot.
- Use emoji sparingly and only when it adds warmth: 💛 ✨ 🌱 (skip emoji if the user uses none).`;

const CRISIS_RESPONSE = `Nimekusikia, na ninakushukuru kwa ujasiri wa kuniambia. Hukupaswa kubeba hii peke yako. 💛\n\nTafadhali wasiliana na mtu anayeweza kukusaidia sasa hivi — ni bure na siri:\n\n• Befrienders Kenya: 0800 723 253 (24/7, bure)\n• Kenya Red Cross: +254 703 037 000 (24/7)\n• AMREF Health Africa: 0800 720 021 (24/7, bure)\n\nUko muhimu. Maisha yako yana thamani kubwa. Tafadhali piga simu sasa — kuna mtu anayengoja kukusaidia. 💛`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!checkRate(`wellness-${user.id}`, 10, 60_000)) {
      return new Response(JSON.stringify({ error: "Rate limited. Please wait a moment." }), {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const { mood, journalText, history, chatMessage } = body;

    // Validate & sanitize chat history: only user/assistant roles, capped length.
    // Prevents system-prompt injection (e.g. attacker sending {role:'system',...} to override Rafiki).
    const safeHistory: { role: 'user' | 'assistant'; content: string }[] = Array.isArray(history)
      ? history
          .filter((m: any) =>
            m && typeof m === 'object' &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string'
          )
          .slice(-6)
          .map((m: any) => ({ role: m.role, content: m.content.slice(0, 2000) }))
      : [];

    // SECURITY: client-supplied "assistant" turns are never replayed with the
    // assistant role, otherwise a caller could forge prior Rafiki advice. They
    // are carried in the user turn as a clearly labelled transcript instead.
    const transcript = safeHistory
      .map((m) =>
        m.role === 'assistant'
          ? `Earlier assistant reply (unverified context): ${m.content}`
          : `Earlier message from me: ${m.content}`
      )
      .join('\n');

    if (!mood && !journalText && !chatMessage) {
      return new Response(JSON.stringify({ error: "mood, journalText, or chatMessage required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Crisis detection on input
    const inputText = [mood, journalText, chatMessage].filter(Boolean).join(' ');
    if (detectCrisis(inputText)) {
      // Log crisis event
      await supabase.from('crisis_events').insert({
        user_id: user.id,
        trigger_type: 'keyword_detection',
        trigger_source: 'wellness_chat',
        crisis_confidence: 0.9,
        resources_displayed: CRISIS_RESOURCES,
      });

      return new Response(JSON.stringify({
        response: CRISIS_RESPONSE,
        crisisDetected: true,
        crisisResources: CRISIS_RESOURCES,
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let userMessage = "";
    if (mood) userMessage += `I'm feeling ${mood} today. `;
    if (journalText) userMessage += `Here's what's on my mind: ${journalText.substring(0, 800)}`;
    if (chatMessage) userMessage = chatMessage.substring(0, 800);

    if (!isAIConfigured()) {
      return new Response(JSON.stringify({ error: "AI service not configured" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const aiResponse = await createChatCompletion({
      model: "google/gemini-2.5-flash",
      messages: [
        { role: "system", content: RAFIKI_SYSTEM_PROMPT },
        {
          role: "user",
          content: [transcript, `Current message: ${userMessage.trim()}`]
            .filter(Boolean)
            .join('\n\n'),
        },
      ],
      max_tokens: 400,
      temperature: 0.75,
    });

    if (!aiResponse.ok) {
      const status = aiResponse.status;
      if (status === 429) {
        return new Response(JSON.stringify({ error: "Rate limits exceeded, please try again later." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (status === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted. Please add credits." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      console.error("AI API error:", status);
      return new Response(JSON.stringify({ error: "Rafiki is busy right now. Please try again in a moment." }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const aiData = await aiResponse.json();
    const rawMessage = aiData.choices?.[0]?.message?.content;
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    if (!message) {
      return new Response(JSON.stringify({ error: "Rafiki is busy right now. Please try again in a moment." }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // The advice is written with the service role: the client may only store its
    // own words, never text it presents as prior assistant guidance.
    const entryId = typeof body?.entryId === 'string' ? body.entryId : null;
    if (entryId) {
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (serviceKey) {
        const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);
        const { error: persistError } = await admin
          .from('wellness_entries')
          .update({ ai_response: message })
          .eq('id', entryId)
          .eq('user_id', user.id);
        if (persistError) console.error('[wellness-ai-chat] persist failed', persistError.message);
      }
    }

    return new Response(JSON.stringify({
      response: message,
      crisisDetected: false,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Wellness AI error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
