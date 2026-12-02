# Phase 2 — Persistent Bonus Amount

## Approval boundary
No application code, database objects, production records, or deployed functions have been changed for Phase 2. This plan requires explicit approval before implementation or production database changes. Deployment is a separate approval boundary; no deployment or publishing is included automatically.

## Confirmed findings
- `profiles.bonus_amount` must be the persistent configuration; `salaries.bonus` is a monthly plan; earned payments remain in `bonus_transactions`.
- The existing salary INSERT/bonus UPDATE trigger copies monthly bonus into the profile, including automatic inserts whose omitted bonus defaults to zero.
- Monthly reset also copies the outgoing monthly bonus into the profile.
- Seeding prefers the previous salary bonus over the profile configuration.
- Attendance deduction, Auto Checkout, and unpaid-leave fallback inserts omit bonus.
- Missing-salary staff display and Auto Weekly Credit assume zero; the existing per-unit RPC also lacks the persistent fallback.
- Monthly-reset's second operation logs a seeding error but still returns success.

## Existing data — do not reconcile automatically
Read-only comparison found these **nine November 2026** differences. Every listed persistent value is currently **0 MMK**.

| Staff | November monthly bonus (MMK) | Persistent configured bonus (MMK) |
|---|---:|---:|
| တီချယ်သင်းသင်းစိန် | 50,000 | 0 |
| ဆရာဇာနည်ထွေး | 330,000 | 0 |
| တီချယ်ခင်မြင့်ဝေ | 50,000 | 0 |
| တီချယ်မေအိဇင် | 40,000 | 0 |
| တီချယ်အိသဥ္ဇာလွင် | 40,000 | 0 |
| တီချယ်ယဥ်မြတ်မွန် | 50,000 | 0 |
| တီချယ်နွေးနန္ဒာ | 40,000 | 0 |
| ဆရာပြည့်ဖြိုးကျော် | 100,000 | 0 |
| ဒေါ်ကေသီ | 30,000 | 0 |

December has 10 staff salary rows, all with zero bonus, matching their profiles. ဦးရဲထွဋ်နိုင် has no December salary row and a configured zero. These observations do not establish whether zero was intentional or which amount should be restored.

**Hold all reconciliation.** Your separate reconciliation answer selects the intended method; it does not authorize rewriting historical salaries, earned payments, or December salaries. Restoring December monthly plans, if wanted, needs separate approval and assessment of already-earned credits.

## Proposed minimal corrections
1. **Protect configuration:** Restrict the existing synchronization function to genuine authenticated Admin bonus changes in the current Myanmar month. Handle INSERT and UPDATE explicitly; automated salary creation must never write persistent configuration. An unchanged bonus during an unrelated save must not reconcile a mismatch.
2. **Seed from configuration:** Use `profiles.bonus_amount` directly when creating new monthly salaries, preserving configured zero and leaving existing rows untouched. Keep the existing salary initialization formula, eligibility, and all other fields unchanged.
3. **Remove reset write-back:** Remove only the outgoing-salary-to-profile bonus copy. Preserve every rollup, deletion, retention rule, date boundary, and reset schedule.
4. **Safe fallback creation:** Add configured bonus to existing profile projections in Attendance deduction and Auto Checkout, and to the existing profile read in the unpaid-leave function. Include it explicitly in new salary rows; do not change deduction amounts or existing `current_salary` formulas. Check read failures instead of treating an unavailable configuration as zero.
5. **Preserve permissions:** The existing salary INSERT financial guard must accept only the exact server-stored configured bonus for an otherwise-authorized non-Admin fallback insert. Keep table policies, grants, Staff Setup access, other protected fields, and all UPDATE restrictions unchanged. This is necessary for unpaid-leave fallback creation when an authorized non-Admin caller has a positive configuration; it must not enable arbitrary bonus selection or direct Staff salary insertion.
6. **Missing monthly values:** Fall back only when the monthly row is absent, not when its bonus is zero. Reuse existing reads in the staff Salary page, Admin bonus dialog, Staff Setup bonus form, Auto Weekly Credit, and existing per-unit RPC. Preserve approval and checkpoint logic and the Phase 1 floored quarter calculation.
7. **Accurate reset result:** Keep the existing reset and seeding operations separate. Return a non-success response when seeding fails, explicitly distinguishing reset completed from seeding failed; do not claim rollback of the already-completed reset. Do not add automatic retries, because rerunning the full reset can repeat unrelated rollups.

## Exact implementation scope
### Application/source files — seven existing files
- `src/pages/SalaryPage.tsx`: missing-row bonus plan fallback only; earned bonus still comes exclusively from transactions.
- `src/pages/SalariesAndBonuses.tsx`: use loaded configuration when no monthly salary exists.
- `src/pages/Staff.tsx`: the same missing-row bonus form fallback, without changing Staff Setup permissions or other fields.
- `supabase/functions/auto-weekly-task-credit/index.ts`: add bonus configuration to its existing staff projection and map; monthly row wins, including zero; check relevant read errors.
- `supabase/functions/apply-attendance-deduction/index.ts`: extend existing missing-salary profile projection and insert payload only, with read-error handling.
- `supabase/functions/auto-checkout/index.ts`: extend existing profile projection and missing-salary insert payload only, with read-error handling.
- `supabase/functions/monthly-reset/index.ts`: seeding-failure response only.

### Database — one new migration updating seven existing SQL functions
- `public.sync_profile_bonus_amount()`
- `public.seed_monthly_salaries(date)`
- `public.monthly_reset_for(date)`
- `public.apply_unpaid_leave_salary()`
- `public.guard_salary_financial_fields()`
- `public.get_my_salary_fields()` — append the requesting user's configured bonus to the existing authorized result, preserving IT Manager masking and existing columns.
- `public.compute_bonus_per_unit(uuid,date)` — add absent-row configuration fallback only; preserve authorization and integer quarter calculation.

Keep existing trigger attachments. The result-type change to `get_my_salary_fields()` requires recreating that existing function inside the migration, with the exact existing execution grants restored; the live dependency check found no dependent database objects. Never edit generated client/types files or old migrations.

No new tables, columns, RPC names, Edge Functions, triggers, policies, schedules, dependencies, polling, or Realtime subscriptions are proposed. No extra client requests or new server query call sites are proposed: extend existing projections and queries. The existing SQL per-unit RPC will consult the profile only when the monthly row is absent; that is an additional conditional internal lookup, not an additional RPC request.

### Verification/documentation
Add focused regression tests and an isolated SQL verification script; update the task checklist and document only the persistence ownership rule. No UI redesign.

## Smallest relevant verification after approval
- Positive configured amount seeds unchanged into a new month; configured zero remains zero.
- Missing monthly rows inherit configuration; an existing monthly zero is never replaced by a positive fallback.
- Attendance, Auto Checkout, and unpaid-leave creation preserve configuration and existing deductions.
- Genuine Admin changes, including changing a positive bonus to zero, persist; automation and unrelated saves do not synchronize configuration.
- Auto Weekly Credit and per-unit RPC use the correct absent-row fallback and keep floor(pot / 4), one-unit credit, eligibility, and checkpoints.
- Earned transaction amounts and yearly progress are not rewritten.
- Simulated seeding failure cannot produce a successful complete-reset response.
- Use focused existing test tooling and automatic app checks; inspect the final diff. Do not manually run a full build.
- Do not run reset, seed, Attendance, checkout, leave approval, or credit operations against real staff/history merely to test. Use isolated fixtures with rollback in a supported non-production test environment. If unavailable, report database behavior as not live-verified rather than changing production records.

## Preservation and completion report
Report exact changed files/objects, focused checks and limitations, new request counts, and whether the migration was applied. Keep historical salaries, historical bonus transactions, yearly totals, task rules, approval flows, attendance/leave/OT calculations, and schedules untouched. Function deployment remains pending your separate approval.
