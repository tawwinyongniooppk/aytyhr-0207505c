/// <reference types="node" />
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { chownSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
const root = mkdtempSync(join(tmpdir(), "manager-task-test-"));
const data = join(root, "data");
const library = join(dirname(dirname(realpathSync("/usr/bin/postgres"))), "lib");
const asNobody = (args: string[]) => execFileSync("runuser", ["-u", "nobody", "--", ...args], { encoding: "utf8", stdio: "pipe" });
const sql = (query: string) => asNobody(["psql", "-X", "-h", root, "-p", "55441", "-U", "nobody", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", query]);
const admin = "00000000-0000-4000-8000-000000000001";
const assistant = "00000000-0000-4000-8000-000000000002";
const staff = "00000000-0000-4000-8000-000000000003";
const event = "00000000-0000-4000-8000-000000000004";
const run = (query: string, caller = admin) => sql(`BEGIN; SET LOCAL test.uid = '${caller}'; ${query}; ROLLBACK;`);
const rpc = (ids: string[], all = false) => `SELECT create_task_with_assignments('Task','', '2027-01-01','2027-01-07',${all},ARRAY[${ids.map(id => `'${id}'::uuid`).join(",")}])`;
let started = false;
beforeAll(() => {
  chownSync(root, 65534, 65534);
  asNobody(["initdb", "-D", data, "-A", "trust", "--no-locale", "-c", `dynamic_library_path=${library}`]);
  asNobody(["pg_ctl", "-D", data, "-l", join(root, "postgres.log"), "-o", `-k ${root} -p 55441 -c listen_addresses=''`, "-w", "start"]);
  started = true;
  sql(`CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE profiles(id uuid PRIMARY KEY,role text,full_name text);
    INSERT INTO profiles VALUES ('${admin}','admin','Admin'),('${assistant}','assistant','Assistant'),('${staff}','staff','Staff');
    CREATE FUNCTION is_admin_or_assistant() RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND role IN ('admin','assistant')) $$;
    CREATE TABLE calendar_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text,description text,start_date date,end_date date,event_type text,visibility text,created_by uuid,assigned_to_all boolean);
    CREATE TABLE calendar_event_assignments(event_id uuid,user_id uuid,submission_status text);
    ${readFileSync('.lovable/proposed-migrations/block-manager-self-assignment.sql','utf8')}`);
}, 30000);
afterAll(() => {
  if (started) asNobody(["pg_ctl", "-D", data, "-m", "immediate", "-w", "stop"]);
  rmSync(root, { recursive: true, force: true });
});
describe("managers need another manager to assign their tasks", () => {
  it.each([admin,assistant])("blocks self assignment through the creation function (%s)", caller => {
    expect(() => run(rpc([caller]),caller)).toThrow(/SELF_ASSIGNMENT_FORBIDDEN/);
  });
  it("rejects the entire selected batch when it includes the caller", () => {
    expect(run(`DO $$ BEGIN ${rpc([staff,admin])}; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'SELF_ASSIGNMENT_FORBIDDEN%' THEN RAISE; END IF; END $$; SELECT count(*) FROM calendar_events; SELECT count(*) FROM calendar_event_assignments`)).toContain("0\n0\n");
  });
  it("retains Admin all-staff assignment including the Assistant", () => {
    expect(run(`${rpc([staff,assistant],true)}; SELECT count(*) FROM calendar_event_assignments`)).toContain("2\n");
  });
  it("retains Assistant assignment to staff", () => {
    expect(run(`${rpc([staff])}; SELECT count(*) FROM calendar_event_assignments`,assistant)).toContain("1\n");
  });
  it("blocks direct own assignment insertion", () => {
    expect(() => run(`INSERT INTO calendar_event_assignments VALUES ('${event}','${admin}','not_started')`)).toThrow(/SELF_ASSIGNMENT_FORBIDDEN/);
  });
  it("blocks direct reassignment to the caller", () => {
    expect(() => run(`INSERT INTO calendar_event_assignments VALUES ('${event}','${staff}','not_started'); UPDATE calendar_event_assignments SET user_id='${admin}'`)).toThrow(/SELF_ASSIGNMENT_FORBIDDEN/);
  });
  it("preserves submission of a task assigned by another manager", () => {
    expect(() => run(`INSERT INTO calendar_event_assignments VALUES ('${event}','${assistant}','not_started'); SET LOCAL test.uid='${assistant}'; UPDATE calendar_event_assignments SET submission_status='submitted'`)).not.toThrow();
  });
  it("preserves automated assignments without a signed-in caller", () => {
    expect(() => run(`INSERT INTO calendar_event_assignments VALUES ('${event}','${admin}','approved')`,"")).not.toThrow();
  });
  it("retains exact-window duplicate validation", () => {
    expect(() => run(`${rpc([staff])}; ${rpc([staff])}`)).toThrow(/TASK_VALIDATION_FAILED/);
  });
});
