/// <reference types="node" />
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { chownSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Execute the actual trigger only in an isolated local PostgreSQL cluster.
// Explicit socket/port/database arguments never use the project's connection.
const root = mkdtempSync(join(tmpdir(), "assignment-guard-test-"));
const data = join(root, "data");
const library = join(dirname(dirname(realpathSync("/usr/bin/postgres"))), "lib");
const asNobody = (args: string[]) => execFileSync("runuser", ["-u", "nobody", "--", ...args], { encoding: "utf8", stdio: "pipe" });
const sql = (query: string) => asNobody(["psql", "-X", "-h", root, "-p", "55439", "-U", "nobody", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", query]);
const self = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
let started = false;

beforeAll(() => {
  chownSync(root, 65534, 65534);
  asNobody(["initdb", "-D", data, "-A", "trust", "--no-locale", "-c", `dynamic_library_path=${library}`]);
  asNobody(["pg_ctl", "-D", data, "-l", join(root, "postgres.log"), "-o", `-k ${root} -p 55439 -c listen_addresses=''`, "-w", "start"]);
  started = true;
  sql(`CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE public.profiles(id uuid, role text);
    INSERT INTO public.profiles VALUES ('${self}', 'admin'), ('${other}', 'assistant');
    CREATE TABLE public.calendar_events(id uuid, end_date date);
    CREATE TABLE public.calendar_event_assignments(
      user_id uuid, event_id uuid, submission_status text NOT NULL DEFAULT 'not_started',
      submitted_at timestamptz, approved_by uuid, approved_at timestamptz,
      rejected_by uuid, rejected_at timestamptz, rejection_reason text, auto_approved boolean DEFAULT false);
    ${readFileSync(".lovable/proposed-migrations/block-self-assignment-review-insert.sql", "utf8")}
    CREATE TRIGGER existing_update_guard BEFORE UPDATE ON public.calendar_event_assignments
      FOR EACH ROW EXECUTE FUNCTION public.guard_event_assignment_protected_fields();`);
}, 30000);

afterAll(() => {
  if (started) asNobody(["pg_ctl", "-D", data, "-m", "immediate", "-w", "stop"]);
  rmSync(root, { recursive: true, force: true });
});

const insert = (caller: string, target: string, status: string, extra = "") =>
  sql(`BEGIN; SET LOCAL test.uid = '${caller}';
    INSERT INTO public.calendar_event_assignments(user_id, submission_status${extra ? ", auto_approved" : ""})
    VALUES ('${target}', '${status}'${extra ? ", true" : ""}); ROLLBACK;`);

describe("self assignment review protection (local database only)", () => {
  it.each([self, other])("blocks a manager's own preapproved insertion (%s)", caller => {
    expect(() => insert(caller, caller, "approved")).toThrow(/SELF_REVIEW_FORBIDDEN/);
  });
  it.each(["submitted", "rejected", "in_progress"])("blocks self insertion in %s status", status => {
    expect(() => insert(self, self, status)).toThrow(/SELF_REVIEW_FORBIDDEN/);
  });
  it("blocks forged automatic approval metadata", () => {
    expect(() => insert(self, self, "not_started", "auto")).toThrow(/SELF_REVIEW_FORBIDDEN/);
  });
  it.each(["not_started", "not_submitted"])("allows legitimate initial self assignment: %s", status => {
    expect(() => insert(self, self, status)).not.toThrow();
  });
  it("preserves another manager's review access", () => {
    expect(() => insert(other, self, "approved")).not.toThrow();
  });
  it("preserves automated operations without an app caller", () => {
    expect(() => insert("", self, "approved")).not.toThrow();
  });
  it("continues to block self approval through UPDATE", () => {
    expect(() => sql(`BEGIN; SET LOCAL test.uid = '${self}';
      INSERT INTO public.calendar_event_assignments(user_id) VALUES ('${self}');
      UPDATE public.calendar_event_assignments SET submission_status='approved' WHERE user_id='${self}';
      ROLLBACK;`)).toThrow(/Only another admin\/assistant/);
  });
});