/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

describe("approvals cannot overwrite a review that finished concurrently", () => {
  it.each(["tasks", "calendar_event_assignments"])("the deadline job only updates still-submitted %s", table => {
    const source = readFileSync("supabase/functions/task-deadline-sweep/index.ts", "utf8");
    const start = source.indexOf(`.from("${table}")`, source.indexOf(table === "tasks" ? "const toApprove = dueDayTasks" : "const toApprove = dueAssigns"));
    const statement = source.slice(start, source.indexOf(";", start)).replace(/\(([ta]): any\)/g, "($1)");
    const row: Record<string, unknown> = { id: "already-reviewed", submission_status: "approved", approved_at: "original" };
    let payload: Record<string, unknown> = {};
    let matches = true;
    const query = {
      from: () => query,
      update: (value: Record<string, unknown>) => { payload = value; return query; },
      in: () => query,
      eq: (key: string, value: unknown) => { matches = matches && row[key] === value; return query; },
    };
    runInNewContext(`supabase${statement}`, { supabase: query, toApprove: [{ id: row.id }], nowIso: "replacement" });
    if (matches) Object.assign(row, payload);
    expect(row.approved_at).toBe("original");
  });
});