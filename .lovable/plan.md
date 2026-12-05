# SmartReach full-system repair, security audit, and live verification

## Outcome
Verify the admin badge end to end, repair confirmed defects and serious security findings, test complete workflows across the app, align the confirmed `craft-your-journey-ecru` Vercel project with this backend, and publish only checked changes. Preserve accounts, business data, payment history, existing migrations, and security policies.

## Confirmed starting point
- Setup already has a searchable badge panel. It calls `admin_set_business_verified`, disables overlapping changes per business, and reads the value back. The database method rejects anonymous/non-admin callers and missing businesses. A successful flip, reload, restoration, and non-admin denial still need end-to-end proof.
- The latest basic security check found no issues, but it is not deep code analysis. The previous completed deep review reported **8 serious findings and 6 warnings**. A fresh deep review is running; its results will be reconciled with the earlier list.
- The current build check fails in `generate-content`: an optional Marketing tone is used as an index.
- The public connection file is absent and ignored. `src/lib/supabaseConfig.ts` contains a hardcoded fallback to a different backend, contrary to the saved configuration rule. This must be repaired without exposing private keys or editing the generated client.
- Environment M-Pesa credentials override credentials saved through Setup. Older test settings can therefore remain active after new live keys are saved.
- The voice-test panel, live-key form, and Continue with Lovable button exist in source. The site is public but has unpublished changes, so their presence on the current live version is not yet confirmed.
- Pull-request security jobs are skipped and the required gate permits those skips. This does not satisfy the intended merge-blocking security coverage.
- No authorized Vercel connection is available in the workspace. The target project is confirmed as `craft-your-journey-ecru`; direct redeployment still requires supported access or an owner-guided step.
- The uploaded “Yesterday” note is historical scan activity, including ignored findings. It is not evidence that the current paths are safe or fixed.

## 1. Prove and repair the admin badge
1. Sign in through the approved admin session and verify the actual role; never grant a role merely to make a test pass.
2. Prefer an isolated test business. Otherwise record the existing badge, flip it through Setup, reload, read back the saved value, and restore the original value.
3. Test anonymous, owner, ordinary member, and cross-business callers against both the admin method and direct writes. Confirm only a platform admin or authorized service automation can change the badge.
4. Repair any demonstrated failure while keeping the admin-only method, read-back confirmation, per-row pending state, and accurate missing-business/error handling.
5. Add permanent regression tests for admin success, non-admin refusal, direct-write prevention, persistence after reload, and the displayed badge matching saved state.

## 2. Fix serious findings and rerun security reviews
Reproduce each reported path against current source, deployed functions, database grants, policies, triggers, and representative isolated records. Fix confirmed vulnerabilities, test legitimate success as well as denial, and mark findings fixed only after focused verification.

Prioritize the previous serious findings:
- Public exposure of the internal operations checklist.
- Member-invented sales affecting Capital eligibility.
- All four reported owner-controlled financing-term paths; group shared causes without assuming one fix closes every entry.
- Fake repayments that reduce debt and erased repayment obligations.

Then investigate the six warnings:
- Global cron details exposed through the Capital voice status.
- Former team members retaining support-ticket access.
- Telegram messaging authorization.
- Workspace MFA enforcement.
- Unilateral contract activation/completion.
- Caller-selected wallet deposit amounts; preserve legitimate top-up amounts unless the evidence shows an authorization or settlement defect.

Run focused regression tests, the basic scan, and another deep review after repairs. Do not ignore findings merely to clear the report. Separate completed results from reviews still running and never call the project clean while material checks are pending.

## 3. Detailed project-wide test analysis
Create a module-by-module matrix covering every registered route and the approved requirements:

- Sign-up, confirmation, email login, password recovery, Google, Continue with Lovable, sign-out, restored sessions, MFA, role checks, and safe return destinations.
- Dashboard, navigation, tabs, global search, settings, onboarding, Help, and public pages.
- Inbox, customers, duplicate merging, inventory, reports, exports, notifications, and automations.
- Marketing generation and saved history, social connections, live studio, analytics, competitor tools, photography, geo tools, bundles, talent, and wellness.
- Till, payment analytics, transaction history, Capital applications/status/voice, SACCO flows, and admin approval/operations pages.
- System Health, cron timelines/retries, security findings, digest trigger, notification bell, SEO monitoring, Remaining Work, and Setup.
- The four authenticated assistant tools only: minimum returned fields, own-business isolation, validation, and retry-safe customer creation.
- Mobile/desktop layout, fonts, contrast, loading/empty/error states, offline behavior, service-worker updates, and reconnect recovery.

For each module report **verified working**, **implemented but failing**, **implemented but unverified**, **not implemented**, or **externally blocked**, with role, environment, evidence, repair/retest result, and exact blocker. Page loading alone is not a passed workflow.

Use controlled, reversible test records. Do not publish public posts, contact real customers, approve advances, or move money merely to exercise a button. Repair reproducible failures in priority order and retain focused tests. Distinguish interface, function, database, provider, and configuration failures.

## 4. Safaricom readiness and payment proof
- Repair the confirmed backend fallback and saved public configuration first. Request specific approval if the managed ignore rule itself must change.
- Test the live-key form’s admin enforcement, validation, rate limits, audit logging, encrypted storage, and refusal of unauthorized reads/writes.
- Make the active credential source explicit so old environment test keys cannot silently override newly saved live keys. Invalidate prior checks whenever a field or mode changes and validate the exact configuration that will be saved.
- Verify the status check, STK prompt, callback, transaction, and wallet settlement all use the same active mode and receiver.
- Add or verify analytics for deposit attempts, successful wallet updates, and failed payments without recording credentials, PINs, or unnecessary customer details.
- Test authentic callbacks, forged callbacks, cancellation/failure, pending transactions, retries, and exactly-once wallet settlement using isolated practice fixtures. Never fabricate a successful real-wallet credit.
- After publication, run **Check my M-Pesa keys** without charging and report the actual source, mode, receiver type, and provider result.
- Real-money verification remains conditional on Safaricom go-live and production credentials: you enter the keys privately, then approve the phone PIN step for the requested KES 10 Till deposit. Verify the provider receipt, completed transaction, exact wallet delta, live refresh, and absence of duplicate credit.

## 5. Vercel alignment and authentication
- Use the confirmed `craft-your-journey-ecru` project. Establish supported, authorized access before changing its settings; otherwise provide an exact owner checklist and do not claim a redeploy occurred.
- Copy only this app’s public connection settings from Setup into the appropriate Vercel environments. Preserve unrelated values; never copy managed AI secrets, service credentials, or another backend’s settings.
- Add the required Vercel authentication return addresses through supported controls where authorized. Redeploy and verify both deployments reach the same accounts, business records, and AI functions.
- Test email sign-in/sign-up, confirmation, password recovery, Google, Continue with Lovable, deep links, restored sessions, sign-out, fonts, and service-worker updates on both deployments. Provider consent requiring your account remains your action.

## 6. Voice and assistant verification
- Test English, Kiswahili, Sheng, and Kenglish: application steps, preserved state, language changes, start/stop/restart, pacing, unavailable-voice fallback, and real repayment figures after refresh.
- Refine wording without changing financial meanings. Publish and verify the voice-test panel on desktop/mobile. Audible pronunciation and available voices require your phone and listening feedback; browser automation cannot certify speech.
- Verify assistant setup instructions and all four tools as an authenticated user, including repeated customer creation and cross-business refusal. ChatGPT account connection and consent require your account.

## 7. Reliable checks, publication, and final report
- Fix the confirmed Marketing type failure and all additional reproducible errors found during the audit.
- Repair pull-request security coverage so required tests execute and fail on regressions. Keep privileged staging credentials away from untrusted pull-request code; use isolated fixtures and verify executed test counts. Confirm branch protection only if repository settings are accessible.
- Run the existing lint, route, webhook, focused security, and platform build/type checks. Fix failures before claiming completion.
- Save changes, run the pre-publication security check, and publish to `https://craft-your-journey-35.lovable.app`. Verify deployment completion separately from the publication request.
- On the published version, test signed-in Setup badge controls, Till, search, fonts, generated/saved Marketing content, Google/Lovable entry points, and the four-language panel.
- Deliver the detailed audit matrix, executed test totals, confirmed fixes, remaining findings, and exact external blockers; update the project roadmap accordingly. Do not promise “everything works” without evidence.

## Technical safeguards
Use the existing React design system, validation, Cloud functions, scoped queries, and additive migration route. Validate deployed grants, policies, functions, and triggers before changing them. Keep roles in the protected role table, enforce business ownership server-side, and never weaken restrictions to make a test pass. Keep credentials and customer details out of logs, screenshots, reports, and chat. Remove only test records created for the audit.

## External blockers
- Safaricom go-live and production credentials; no real-money test while they remain unavailable.
- Authorized access to the confirmed Vercel project, or your guided configuration and redeploy.
- Your phone for the M-Pesa PIN and audible voice verification; your Google/Lovable/ChatGPT consent where required.
- Inbox receipt confirmation if mailbox access is unavailable; provider acceptance alone is not delivery proof.
- Financing-model choices stay with you; the audit will not select or alter financing figures.
