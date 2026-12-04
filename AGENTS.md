# Agent rules

- Keep `.env` (public backend URL/publishable key only) tracked and out of .gitignore; published builds read it, and without it the app points at no or the wrong backend.
- Never hardcode a fallback backend URL/key in src/integrations/supabase/client.ts; it must read only the VITE_ env values.
- Privileged Telegram configuration must validate the authenticated caller as business owner or platform admin before external calls or service-client writes; team membership alone is insufficient.
- Invitation email access must use server-held mailbox verification, not a caller-controlled email claim; this prevents cross-address disclosure.
- Repayment functions must explicitly authorize service automation or a signed-in admin, including every overload; a null identity is never authorization.
- Completed M-Pesa transaction creation and payment classifications are server-controlled; client-entered records must not inflate verified financing income.
- Admin badge changes use the authorized database method and read back the saved value before confirming success; overlapping changes are disabled per business.
