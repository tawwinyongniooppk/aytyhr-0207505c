/// <reference types="node" />
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { chownSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "selected-security-test-"));
const data = join(root, "data");
const library = join(dirname(dirname(realpathSync("/usr/bin/postgres"))), "lib");
const asNobody = (args: string[]) => execFileSync("runuser", ["-u", "nobody", "--", ...args], { encoding: "utf8", stdio: "pipe" });
const sql = (query: string) => asNobody(["psql", "-X", "-h", root, "-p", "55440", "-U", "nobody", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", query]);
const admin = "00000000-0000-4000-8000-000000000001";
const assistant = "00000000-0000-4000-8000-000000000002";
const staff = "00000000-0000-4000-8000-000000000003";
const itManager = "00000000-0000-4000-8000-000000000004";
const run = (query: string, caller = admin) => sql(`BEGIN; SET LOCAL test.uid = '${caller}'; ${query}; ROLLBACK;`);
let started = false;
beforeAll(() => {
  chownSync(root, 65534, 65534);
  asNobody(["initdb", "-D", data, "-A", "trust", "--no-locale", "-c", `dynamic_library_path=${library}`]);
  asNobody(["pg_ctl", "-D", data, "-l", join(root, "postgres.log"), "-o", `-k ${root} -p 55440 -c listen_addresses=''`, "-w", "start"]);
  started = true;
  sql(readFileSync("src/test/selectedSecurity.schema.sql", "utf8") + readFileSync(".lovable/proposed-migrations/selected-security-guards.sql", "utf8"));
  sql(`CREATE TRIGGER leave_guard BEFORE UPDATE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION public.guard_leave_request_protected_fields();
    CREATE TRIGGER manual_deduction AFTER INSERT OR DELETE ON public.leave_manual_deductions FOR EACH ROW EXECUTE FUNCTION public.apply_manual_deduction_change();
    CREATE TRIGGER task_guard BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.guard_task_protected_fields();
    CREATE TRIGGER assignment_guard BEFORE UPDATE ON public.calendar_event_assignments FOR EACH ROW EXECUTE FUNCTION public.guard_event_assignment_protected_fields();
    CREATE TRIGGER attendance_clock BEFORE INSERT ON public.attendance FOR EACH ROW EXECUTE FUNCTION public.compute_attendance_late_minutes_on_insert();
    CREATE TRIGGER overtime_guard BEFORE UPDATE ON public.overtime_requests FOR EACH ROW EXECUTE FUNCTION public.guard_overtime_protected_fields();`);
}, 30000);
afterAll(() => {
  if (started) asNobody(["pg_ctl", "-D", data, "-m", "immediate", "-w", "stop"]);
  rmSync(root, { recursive: true, force: true });
});

describe("selected security rules in an isolated PostgreSQL database", () => {
  it("keeps event attribution immutable while allowing other edits", () => {
    expect(() => run(`INSERT INTO calendar_events(created_by) VALUES ('${staff}'); UPDATE calendar_events SET created_by='${staff}'`)).toThrow(/EVENT_CREATOR_IMMUTABLE/);
    expect(run(`INSERT INTO calendar_events(created_by) VALUES ('${staff}'); UPDATE calendar_events SET end_date=CURRENT_DATE; SELECT created_by='${admin}' FROM calendar_events`)).toContain("t\n");
  });
  it("prevents a manager from changing a leave request's employee", () => {
    expect(() => run(`INSERT INTO leave_requests(user_id) VALUES ('${staff}'); UPDATE leave_requests SET user_id='${assistant}'`)).toThrow(/LEAVE_OWNER_IMMUTABLE/);
  });
  it("rejects deductions exceeding available leave and preserves the balance", () => {
    expect(() => run(`INSERT INTO leave_balances(user_id,balance) VALUES ('${staff}',2); INSERT INTO leave_manual_deductions(user_id,days) VALUES ('${staff}',3)`)).toThrow(/INSUFFICIENT_LEAVE_BALANCE/);
    expect(run(`INSERT INTO leave_balances(user_id,balance) VALUES ('${staff}',2); INSERT INTO leave_manual_deductions(user_id,days) VALUES ('${staff}',1.5); DELETE FROM leave_manual_deductions; SELECT balance FROM leave_balances`)).toContain("2.0\n");
  });
  it("deducts and refunds exactly once per approved leave transition", () => {
    expect(run(`INSERT INTO leave_requests(user_id) VALUES ('${staff}'); UPDATE leave_requests SET status='approved'; SELECT balance FROM leave_balances; UPDATE leave_requests SET status='rejected'; SELECT balance FROM leave_balances; SELECT balance_deducted FROM leave_requests`)).toContain("9\n");
    expect(run(`INSERT INTO leave_requests(user_id) VALUES ('${staff}'); UPDATE leave_requests SET status='approved'; UPDATE leave_requests SET status='rejected'; SELECT balance FROM leave_balances; SELECT balance_deducted FROM leave_requests`)).toContain("10\nf\n");
  });
  it.each([admin, assistant, staff])("uses server time and Myanmar date for the caller's attendance (%s)", caller => {
    expect(run(`INSERT INTO attendance(user_id,date,check_in_time) VALUES ('${caller}','2000-01-01','2000-01-01'); SELECT date=(now() AT TIME ZONE 'Asia/Yangon')::date AND check_in_time=now() FROM attendance`, caller)).toContain("t\n");
  });
  it("preserves another manager's historical attendance and automated insert", () => {
    expect(run(`INSERT INTO attendance(user_id,date,check_in_time) VALUES ('${staff}','2000-01-01','2000-01-01'); SELECT date='2000-01-01' AND check_in_time='2000-01-01' FROM attendance`)).toContain("t\n");
    expect(run(`INSERT INTO attendance(user_id,date,check_in_time) VALUES ('${staff}','2000-01-01','2000-01-01'); SELECT date='2000-01-01' AND check_in_time='2000-01-01' FROM attendance`, "")).toContain("t\n");
  });
  it.each(["tasks", "calendar_event_assignments"])("protects existing %s approval history without blocking first review or rejection", table => {
    const owner = table === "tasks" ? "assignee_id" : "user_id";
    expect(() => run(`INSERT INTO ${table}(${owner}) VALUES ('${staff}'); UPDATE ${table} SET submission_status='approved',approved_by='${admin}',approved_at=now(); UPDATE ${table} SET approved_by='${assistant}'`)).toThrow(/APPROVAL_HISTORY_IMMUTABLE/);
    expect(() => run(`INSERT INTO ${table}(${owner}) VALUES ('${staff}'); UPDATE ${table} SET submission_status='approved',approved_by='${admin}',approved_at=now(); UPDATE ${table} SET submission_status='rejected',approved_by=null,approved_at=null`)).not.toThrow();
  });
  it.each([admin,assistant])("blocks a manager's own overtime approval (%s)", caller => {
    expect(() => run(`INSERT INTO overtime_requests(user_id) VALUES ('${caller}'); UPDATE overtime_requests SET status='approved',reviewed_by='${caller}'`, caller)).toThrow(/Only admin\/assistant/);
    expect(() => run(`INSERT INTO overtime_requests(user_id) VALUES ('${staff}'); UPDATE overtime_requests SET status='approved',reviewed_by='${caller}'`, caller)).not.toThrow();
  });
  it("binds task creation to server time and prevents later backdating", () => {
    expect(run(`INSERT INTO tasks(assignee_id,created_at) VALUES ('${staff}','2000-01-01'); SELECT created_at=now() FROM tasks`)).toContain("t\n");
    expect(() => run(`INSERT INTO tasks(assignee_id) VALUES ('${staff}'); UPDATE tasks SET created_at='2000-01-01'`)).toThrow(/TASK_CREATION_TIME_IMMUTABLE/);
  });
  it("reserves notification delivery results for the sender while retaining draft edits", () => {
    expect(() => run(`INSERT INTO notifications(title) VALUES ('draft'); UPDATE notifications SET sent_count=99` ,itManager)).toThrow(/DELIVERY_RESULTS_SERVER_ONLY/);
    expect(() => run(`INSERT INTO notifications(status) VALUES ('sent')`,itManager)).toThrow(/DELIVERY_RESULTS_SERVER_ONLY/);
    expect(() => run(`INSERT INTO notifications(title) VALUES ('draft'); UPDATE notifications SET title='edited'`,itManager)).not.toThrow();
    expect(() => run(`INSERT INTO notifications(title) VALUES ('draft'); UPDATE notifications SET status='sent',sent_count=1,sent_at=now()`, "")).not.toThrow();
  });
  it.each([admin, assistant, itManager, staff])("keeps yearly bonus progress owner-only (%s)", caller => {
    expect(run(`INSERT INTO yearly_bonus_progress(user_id) VALUES ('${admin}'),('${staff}'),('${assistant}'),('${itManager}'); SET LOCAL ROLE authenticated; SELECT count(*) FROM yearly_bonus_progress`,caller)).toContain("1\n");
  });
  it("limits salary reads to the owner or Admin, not IT management", () => {
    const seed = `INSERT INTO salaries(user_id) VALUES ('${admin}'),('${staff}'),('${itManager}'); SET LOCAL ROLE authenticated; SELECT count(*) FROM salaries`;
    expect(run(seed,itManager)).toContain("1\n");
    expect(run(seed,admin)).toContain("3\n");
  });
  it("removes device tokens when a current account's profile is deleted", () => {
    expect(run(`INSERT INTO fcm_tokens(user_id,token) VALUES ('${staff}','local-test'); DELETE FROM profiles WHERE id='${staff}'; SELECT count(*) FROM fcm_tokens`)).toContain("0\n");
  });
});
