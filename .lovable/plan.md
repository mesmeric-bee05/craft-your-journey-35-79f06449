# SmartReach verification, repairs, and live setup

## Goal
Verify the verified-badge controls, repair demonstrated failures across the project, publish the checked changes, and produce an evidence-based report of what works and what remains blocked. Preserve existing accounts, business data, payment records, and security protections.

## Confirmed starting point
- The Setup badge switch **already calls** `admin_set_business_verified`. The database method checks platform-admin status. Successful use and persistence still need verification; rewiring it again is unnecessary.
- The live app is published, but publication settings show saved changes awaiting publication.
- The existing security workflow skips its integration suites on pull requests and allows those skips through its final gate. A green check does not currently prove those suites ran.
- Complete environment payment credentials currently take precedence over credentials saved through Setup. Saving new credentials alone may not change the active payment configuration.
- Safaricom production credentials are **not ready**: you are awaiting go-live. No real payment or switch to live mode will be attempted meanwhile.
- Source includes a broad set of business modules, security tests, four-language voice diagnostics, and credential validation. Their presence is not evidence that every workflow works.

## 1. Verify admin badge changes first
- Sign in through the approved admin session process and confirm the actual account has the platform-admin role; never grant that role merely to make a test pass.
- Use a controlled business fixture where possible. Otherwise record your business's existing badge, flip it, reload and read it back, then restore the original value unless you explicitly want the new value kept.
- Check anonymous users, ordinary members, and owners cannot change the badge through the method or direct writes. Confirm public-facing badge display follows the saved value.
- Repair demonstrated failures. Add a disabled/pending state to prevent conflicting clicks and distinguish permission errors from other failures. Make a nonexistent business return an honest error rather than apparent success.
- Keep permanent regression tests for admin success, non-admin denial, and direct-write prevention.

## 2. Detailed project-wide audit and repair
Create a module-by-module test matrix covering public pages, onboarding, dashboard, inbox, customers, inventory, Marketing Studio, social channels, live streaming, automations, reports, talent, bundles, wellness, competitor intelligence, photography, geo tools, payments/Till, Capital, SACCOs, settings, Help, MCP, and all admin monitoring pages.

For each module, report one of:
- **Verified working** — a concrete workflow passed, with environment, role, and evidence.
- **Implemented but failing** — reproducible failure, cause, repair, and retest result.
- **Implemented but unverified** — exists, but a required account, fixture, provider, or device is unavailable.
- **Not implemented** — an agreed requirement has no implementation, confirmed against the relevant approved plans/documents.
- **Blocked externally** — exact prerequisite and who must supply it.

Test actual actions and read-back, not just page loading:
- Sign-up confirmation, email sign-in, password reset, Google and Continue with Lovable, sign-out, session restoration, MFA where enabled, and return destinations on both deployments. Read hosted auth settings before declaring a provider configured. Provider consent that requires your account stays a guided user step.
- Navigation, tabs, search, forms, loading/empty/error states, exports, mobile layouts, contrast, fonts, and runtime/network errors.
- Marketing generation and saved history; customer create/edit/duplicate protection; inventory mutations; wallet transaction history; Capital status and repayment summaries; monitoring timelines, manual actions, and notification read-back.
- Database grants, row-level isolation, role restrictions, function authorization, input validation, secret handling, payment atomicity/idempotency, storage access, and sensitive-data minimization. Include cross-business denial **and** authorized success tests.
- Four MCP tools only: authenticated listing, limited returned fields, own-business access, customer creation, and repeated/concurrent retry protection. Do not add unrelated tools.
- Four-language voice steps, language switching without losing data, restart/stop, missing voices, fallback, and updated repayment figures. Real-phone pronunciation and audible playback remain your listening check.
- PWA installation/update/offline behavior, cache handling, and recovery after reconnecting.

Repair reproducible defects and authorized security issues in priority order. Do not invent new business rules or financing figures to fill a gap. Retest each repair and keep focused regression tests.

## 3. Fresh security review and reliable checks
- After approval, run both the basic check and deep security review. The deep review runs asynchronously; distinguish results received from review still pending.
- Investigate actionable findings, repair them without weakening access controls, run focused tests, and mark findings fixed only after verification. Do not ignore findings merely to clear the report.
- Ensure pull requests run useful security regression checks and cannot pass by silently skipping required coverage. Keep privileged staging checks isolated from untrusted pull-request code.
- Check fixture availability and expected executed test counts. Replace impossible credential requirements with a supported isolated test approach; never request unavailable Cloud service keys or database passwords.
- Use the platform's automatic build/type checks, existing lint/route/webhook checks, and focused test suites. Inspect resulting errors and repair them before claiming completion. Confirm repository branch-protection settings only if access is available; otherwise provide the exact remaining owner action.

## 4. Prepare Safaricom safely; hold real money
- Verify admin-only credential form, validation, rate limits, audit events, protected storage, and unauthorized read/save denial. Never put credentials in chat, logs, screenshots, or website code.
- Test invalid credentials, stale validation after edits, test/live selection, rejected-key non-overwrite, callback authentication, and exactly-once wallet settlement using controlled sandbox/staging fixtures. Never send a forged success callback into a real wallet.
- Make active credential-source selection explicit so old environment settings cannot silently override newly saved credentials. Confirm deposits and the key-status check use the same approved configuration.
- After publication, check current configuration without a charge and report test/live status accurately. OAuth acceptance alone does not prove a payment can settle.
- **After Safaricom go-live:** you enter production credentials privately through Setup, validate and save them, then run “Check my M-Pesa keys.” Only then perform an explicitly approved KES 10 deposit. You enter the PIN on your phone; verify the provider receipt, completed transaction, and wallet change without double credit.

## 5. Align Vercel with the live app
- Check whether authorized Vercel project access is available. If it is, update only this project's public connection settings and redeploy. Otherwise guide you through Setup → Vercel environment settings → redeploy, then verify the result.
- Do not delete unrelated settings, change another project's backend, expose private keys, or copy managed AI secrets. Preserve the tracked public settings used by the Lovable app.
- Check the allowed return links and provider behavior for the Vercel address; apply supported configuration or provide the exact owner step when access is unavailable.
- Verify both links against the same sign-in/data/service connection, including deep links and password recovery. Repair the confirmed service-worker header path mismatch and test deployed update behavior.

## 6. Publish, verify, and deliver the findings
- Publish checked changes to https://craft-your-journey-35.lovable.app after the pre-publication security check. Clearly disclose any asynchronous security review still pending.
- Verify the published version on desktop and mobile: signed-in Setup badge controls, Till, Capital voice panel, fonts, search, and a generated/saved Marketing post. Confirm deployed functions and database changes, not just frontend publication.
- Deliver a detailed audit report with module status, executed tests, remaining defects, and exact blockers; update the roadmap so completed work is not carried forward as unfinished.
- No claim of “everything works” without evidence. Real payment settlement, Google/ChatGPT account consent, inbox receipt, and real-device speech are separately labelled if they remain unverified.

## Technical approach
Use existing React, design components, query patterns, validation, and Cloud functions. Validate live grants/functions before changing schema; use additive migrations and preserve security/data. Use isolated role/business fixtures, clean up only created test records, and cap browser-test workers. Keep audit evidence free of customer details, credentials, tokens, and private financial data.

## External prerequisites
- Safaricom production approval and credentials: awaiting go-live; real payment remains blocked.
- Vercel project authorization, or your guided environment update and redeploy.
- Your phone for M-Pesa PIN and four-language listening; your provider account for final sign-in/assistant consent.
- Any financing-model decision remains with you; this audit will not choose figures on your behalf.
