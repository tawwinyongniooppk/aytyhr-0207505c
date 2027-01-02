# Selected security findings (January 1)
- [x] Follow-up selection: block manager self-assignment through the task RPC and direct assignment INSERT/reassignment. Admin all-staff and Assistant staff-only UI already exclude the caller, so those workflows remain unchanged; no existing tasks/credits changed.
- [x] Remove the remaining inline credential argument from the future auto-checkout schedule generator; use its already-loaded vault credential. Do not execute the generator or change current schedules. Old credential revocation remains unverified.
- [x] Use one-hour new notification image links and renew saved links for composer previews/new dispatches; deploy only dispatch-notification. Existing sent records and stored images remain untouched. All 60 focused tests and mocked browser preview/edit checks passed; automatic build OK.
- [ ] Complete the two authorized security repairs only after the access blockers below are resolved; stop before destructive operations and preserve all images, references, payroll logic, and schedules.
- [x] Fix and mark fixed 13 of the 16 newly selected grouped Security tab issues; all other finding statuses remain untouched.
- [x] Apply selected attribution, attendance-clock, approval-history, leave-balance, overtime, notification-result, and private-read guards without recalculating historical records.
- [x] Deploy current-account recipient validation and race-safe deadline approval; verify live guards and account-deletion cascade read-only.
- [x] All 54 focused security and salary tests passed; browser-only mocked checks passed for both task sources (first approval/stale review rejection) and sent-notice editing without changing its delivery result. Latest automatic build OK.
- [x] Self-assigned bonus restriction: safe fix confirmed against existing task-assignee role filters and applied; assignment-to-all workflow is preserved.
- [ ] Revoke year-long image links: authorized on January 1 at 15:52 UTC, but the scoped Storage API listing returned HTTP 403. All 11 objects remain in the private bucket; replacement reads and authorized-user image access cannot be verified, so no objects or references were changed and no old links were revoked.
- [ ] Publish frontend approval and notification-edit corrections; awaiting the user's publishing request. Real device push delivery remains unverified; direct live checks were blocked by the connection layer.
- [x] Apply only the self-assignment INSERT review guard; preserve existing UPDATE protections, automation, and historical data.
- [x] Eleven isolated local PostgreSQL regression tests passed; production function and INSERT trigger verified read-only; automatic build OK. Selected self-assignment finding marked fixed.
- [ ] Resolve the exposed legacy scheduled-job credential: temporary replacement jobs are explicitly authorized by the January 1 16:05 UTC payroll-only request. Live non-executing authentication verification remains blocked; see the payroll-only record below. No secrets, callbacks, or schedules were changed.

# Payroll-only authentication migration (January 1, 16:05 UTC)
- [x] Read the authorization: temporary replacement jobs permitted; no overlapping payroll execution, real deductions, image changes, unrelated fixes, or broad scans permitted. Stop before disabling working jobs if a safe cutover cannot be verified.
- [x] Inspect existing schedules: task-deadline-sweep (239), `25 17 7,14,21,27 * *`; yearly-leave-balance-reset (301), `29 17 31 5 *`; monthly-reset-last-day (303), `28 17 28-31 * *`; auto-weekly-task-credit (314), `25 17 1,8,15,22 * *`; attendance-checkout-sweep-daily (475), `15 9 * * *`. All active, unmanaged, without verified live target/body metadata. Scheduler timezone GMT; database timezone UTC. No schedules changed.
- [x] Check safe rejection only: POST requests with a deliberately invalid, non-secret bearer to auto-checkout, task-deadline-sweep, auto-weekly-task-credit, and monthly-reset all returned connection-layer HTTP 403, code 1010, instead of a handler authentication result. No valid payroll invocation or deductions executed.
- [x] Confirm the managed scheduling secret is configured, without reading or exposing it. No new secret provisioned or rotated; no replacement created, old job disabled, handler deployed, or credential revoked. Only this roadmap record changed.
- [ ] Blocker: establish a working live callback verification path and verify each old job's actual target/body before preparing dry-run replacements. Local tests alone cannot confirm deployed authentication or safe non-overlapping cutover.
- [ ] Once live verification is available: test authenticated dry-run and legacy rejection, stage replacements safely, verify no in-flight old operation, perform non-overlapping cutover preserving exact schedules, confirm replacements, then retire legacy authentication only when rollback is safe. The critical finding remains active; duplicate-execution protection is not implemented or verified. Existing working jobs and rollback state remain untouched.

# Scoped text layout fixes
- [x] Preserve the existing desktop salary-summary spacing, mobile Myanmar-name clearance, and mobile My ID address layout changes.
- [x] Verify four salary cards at 1280px and Myanmar name/address at 390px and 360px using browser-only mocked network data; no production calls or writes and no page/same-origin errors.
- [x] Review screenshots and confirm the automatic frontend build is OK.
- [ ] Publish these visual changes; waiting for the user's publishing request. Actual signed-in production display remains unverified.

# Urgent Admin Staff Setup and salary save permissions
- [x] Trace only the Admin and Assistant Admin save paths, role checks, grants, and field guards.
- [x] Implement the narrow permission correction while preserving Phase 2 and Admin-only financial protection.
- [x] Prepare separate proposed SQL without applying, deploying, publishing, or changing production data.
- [x] Run focused local permission and zero-bonus checks; typecheck and automatic preview build pass.
- [x] Apply only `.lovable/proposed-migrations/admin-staff-save-permissions.sql`; migration succeeded without errors and without changing existing application records.
- [x] Staff Setup frontend publishing completed; user confirmed all five live permission checks passed. Do not revisit this fix.

# Phase 2 persistent bonus configuration
- [x] Existing Phase 2 source and focused regression tests are prepared.
- [x] Applied existing Phase 2 SQL once as 0003_phase2_bonus_persistence; all four live function definitions verified by read-only query.
- [x] Deployed only apply-attendance-deduction, auto-checkout, auto-weekly-task-credit, and monthly-reset from existing source; deployment tool reported success for all four.
- [x] Frontend automatic build reports build OK; nine existing bonus regression tests passed; basic prepublish security checks passed without additional fixes.
- [x] Publishing requested for https://aytyhr.lovable.app; tool reports scheduled, not completed.
- [ ] Confirm frontend publishing completion; waiting for deployment completion notice.
- [ ] Live Phase 2 verification without changing historical records; monthly reset and actual bonus saves require separate safe test conditions.
- [ ] Reconcile the nine differing staff configurations individually; blocked awaiting each staff member's correct amount and scoped reconciliation approval.

# Phase 1 bonus calculation corrections
- [x] Floor the initial weekly credit, backfill, and staff Bonus Unit display; correct only the obsolete task-unit description.
- [x] Three focused calculation regression tests and diff checks passed; automatic preview build reports build OK; nothing deployed or published.

# My ID visual redesign
- [x] Refine live card layout and CSS-only lighting without changing data loading.
- [x] Redesign existing Canvas download as a complete static print card.
- [x] Verify isolated sample rendering at 360/768/1280px, reduced motion, zero download requests, and complete 1200×2280 PNG.
- [ ] Verify actual signed-in employee photo/logo and download through My ID; blocked because no requesting-user auth account matches and no session is available.

# Notification reliability
- [x] Inspect notification sources and live schedules; document the 23-event-family matrix and remaining risks in notification-audit.md.
- [x] Gate Attendance on notification permission and successful existing device registration, retaining location enforcement and notification controls.
- [x] Deploy targeted sender and weekly notification fixes; 13 focused tests passed and latest automatic app checks passed.
- [ ] Verify authenticated Attendance/setup, real token registration, and foreground/background/both-party delivery; blocked by unavailable authorized session and real-device environment.
- [ ] Resolve Notification Centre concurrency/replay and ambiguous duplicate-message rules; blocked pending explicit delivery/idempotency design approval or intended-rule clarification.

# Payroll authentication migration (January 2, 01:06 UTC) — paused, credits ran out
- [x] HTTP 403 root cause: the earlier probes were sent with a Python client whose signature the connection layer blocks (code 1010). It was a probe problem, not a payroll problem. The same requests sent with curl reach all four handlers and return their own 401.
- [x] Deployed auto-checkout, task-deadline-sweep, auto-weekly-task-credit and monthly-reset with a shared authorization helper: managed scheduler credential, service role, and (temporarily) the legacy vault credential. A body of `{"auth_check": true}` from an authorized caller returns 200 without running the handler. Payroll calculation code untouched.
- [x] Verified live: invalid bearer -> 401 from the new handler version on all four; the credential literal written in the old migration -> 401 on all four (it is not the value currently accepted). No payroll executed.
- [x] Created four managed verification jobs (ids 476-479, `payroll-*-managed`), body `{"auth_check": true}`, schedule `16 1 2 1 *`. They cannot run payroll. Original jobs 239, 303, 314, 475 are active and unchanged.
- [ ] Not yet confirmed: the result of the 01:16 UTC managed auth_check run (read the four handlers' logs for "auth_check ok via managed").
- [ ] Not done: switch jobs 476-479 to the real schedules/body, apply `.lovable/proposed-migrations/retire-legacy-checkout-schedule-generator.sql` (otherwise a profile/settings change recreates the legacy checkout job), disable old jobs, remove the temporary legacy acceptance from the four handlers, mark the finding fixed. Until then jobs 476-479 must stay as auth_check only, or be deleted, to avoid duplicate payroll runs.
