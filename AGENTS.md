# Agent rules

- Keep `.env` (public backend URL/publishable key only) tracked and out of .gitignore; published builds read it, and without it the app points at no or the wrong backend.
- Never hardcode a fallback backend URL/key in src/integrations/supabase/client.ts; it must read only the VITE_ env values.
- Privileged Telegram configuration must validate the authenticated caller as business owner or platform admin before external calls or service-client writes; team membership alone is insufficient.
- Invitation email access must use server-held mailbox verification, not a caller-controlled email claim; this prevents cross-address disclosure.
