# Selected security verification — January 1, 2027

Scope: only the 17 selected findings, grouped into 16 Security tab issues. Management reported 13 fixed, 0 ignored, 3 remaining. The earlier self-assignment INSERT finding and all unselected findings were left untouched.

## Rules and paths checked

| Rule in the owner's terms | Read or exercised paths | Result |
| --- | --- | --- |
| A task must show its real assigner. | CalendarPage task creation; create_task_with_assignments; StaffTaskView attribution; calendar_events INSERT/UPDATE policy and new trigger | Creator bound on creation, immutable for signed-in edits. Existing events untouched. |
| Approval history cannot be replaced by repeating approval. | Tasks loading; AdminTaskDashboard approval/rejection; task and assignment guards; task-deadline-sweep approval batches | Guard blocks replacement metadata on approved rows; UI and job updates condition on submitted state. Legitimate rejection remains supported. Both UI sources exercised with browser-only mocked requests. |
| An employee's check-in date/time must come from the school clock, including a manager checking in personally. | Attendance check-in and saved-row handling; compute_attendance_late_minutes_on_insert; existing guard and geofence triggers; apply-attendance-deduction and auto-checkout salary consumers | Personal INSERT takes server time and Myanmar date; other-manager historical operations and automation preserved. Existing rows untouched. Local tests exercise all primary personal roles. |
| Leave cannot be moved to another employee. | Leave review and rollback paths; guard_leave_request_protected_fields | Signed-in changes of user_id blocked before the privileged bypass. Review payloads retain the original employee. |
| Leave deductions/refunds must balance and run once. | ManualDeductionPanel creation/deletion; apply_manual_deduction_change; four live apply_leave_balance_change trigger registrations; Leave reviews; SalaryPage leave consumer | New oversized deductions fail atomically. Exactly one existing BEFORE balance trigger remains; local approval/reversal tests restore exactly the initial balance. No historical repair or recalculation performed. |
| Another manager must approve personal overtime. | guard_overtime_protected_fields | Both old and new owner must differ from the reviewer before privileged review access applies. Final-row protection remains unchanged. Local self/other-manager tests passed. |
| Salary and yearly-progress reads must match the selected privacy findings. | SalariesAndBonuses salary reads; SalaryPage and Attendance own salary reads; YearlyBonusSection own progress query; live SELECT policies | Salary table reads limited to owner/Admin; yearly progress table reads owner-only. Local authenticated-role tests passed. No other financial tables or RPC permissions changed. |
| Deleted accounts must not receive private notifications. | delete-account auth deletion; live profiles deletion cascade; send-push all caller branches; dispatch-notification specific audience resolver | All senders revalidate current profiles; new token foreign key cascades future profile deletions. Existing orphan tokens are filtered, not modified. Saved audiences are revalidated. Local tests cover deleted/current recipients, batching, lookup failure, and cascade. |
| Reached counts and sent state must reflect the real sender. | NotificationCentre; NotificationComposer creation/update/send; NotificationsTable duplicate/edit/count display; dispatch-notification result writes; new notifications trigger | Signed-in inserts must be drafts and cannot forge delivery results. Edits retain sender-owned status. Sent-notice browser check preserves original count/time and successful content editing. Automated result writes remain allowed. |

## Verification limits

- 54 focused tests passed across eight files, including the existing salary, permissions, and self-assignment regression suites.
- Local PostgreSQL tests use a disposable socket-only cluster, never the project's connection.
- Five real-page browser scenarios passed with synthetic intercepted requests; no production writes or push sends.
- Migration applied and live trigger/policy/foreign-key structure verified read-only.
- Only send-push, dispatch-notification, and task-deadline-sweep were deployed; deployment tool reported success.
- Automatic build after the last frontend edits: build OK.
- Direct live callback checks were refused by the connection layer (403, code 1010); they did not verify handler authentication or real device delivery.
- Independent automated review was unavailable on this Free workspace.
- Frontend publishing has not been requested or performed this turn.

## Contextual approval still required

1. Restrict self-created bonus assignments without silently changing assignment-to-all eligibility or automatic credits.
2. Replace existing notification images to revoke old year-long signed links; reducing expiry for new links cannot revoke previously issued links.
3. Coordinate transition of unmanaged scheduled callbacks away from the exposed legacy credential; do not blindly replace the bearer or interrupt payroll jobs. Existing schedule metadata was inspected; no schedules/secrets were changed this turn.

These three selected issues remain active and were not ignored or marked fixed.