import { beforeEach, describe, expect, it, vi } from "vitest";

const env: Record<string, string> = {
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test-value",
  LOVABLE_CRON_SECRET: "managed-scheduler-test-value",
};
(globalThis as any).Deno = { env: { get: (k: string) => env[k] } };

const load = () => import("../../supabase/functions/_shared/scheduled-auth.ts");
const call = (bearer?: string, body: unknown = {}) =>
  new Request("https://example.test/functions/v1/auto-checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body),
  });

describe("scheduled payroll handler authorization", () => {
  beforeEach(() => vi.spyOn(console, "log").mockImplementation(() => {}) && vi.spyOn(console, "warn").mockImplementation(() => {}));

  it("rejects a missing, anon or unknown credential", async () => {
    const { authorizeScheduledRequest } = await load();
    for (const bearer of [undefined, "sb_publishable_anon", "legacy-exposed-credential"]) {
      const res = await authorizeScheduledRequest(call(bearer), "auto-checkout", {});
      expect(res?.status).toBe(401);
    }
  });

  it("lets the managed scheduler and the service role run the handler", async () => {
    const { authorizeScheduledRequest } = await load();
    expect(await authorizeScheduledRequest(call(env.LOVABLE_CRON_SECRET), "auto-checkout", {})).toBeNull();
    expect(await authorizeScheduledRequest(call(env.SUPABASE_SERVICE_ROLE_KEY), "auto-checkout", {})).toBeNull();
  });

  it("answers an authorized auth_check without running the handler", async () => {
    const { authorizeScheduledRequest } = await load();
    const res = await authorizeScheduledRequest(call(env.LOVABLE_CRON_SECRET, { auth_check: true }), "auto-checkout", {});
    expect(res?.status).toBe(200);
    expect(await res!.json()).toEqual({ ok: true, auth_check: true, via: "managed" });
  });

  it("never answers auth_check for an unauthorized caller", async () => {
    const { authorizeScheduledRequest } = await load();
    const res = await authorizeScheduledRequest(call("wrong", { auth_check: true }), "auto-checkout", {});
    expect(res?.status).toBe(401);
  });

  it("payroll handlers no longer consult the legacy vault credential", async () => {
    const fs = await import("node:fs");
    for (const fn of ["auto-checkout", "task-deadline-sweep", "auto-weekly-task-credit", "monthly-reset"]) {
      const src = fs.readFileSync(`supabase/functions/${fn}/index.ts`, "utf8");
      expect(src).toContain("authorizeScheduledRequest(req");
      expect(src).not.toContain("verify_cron_secret");
    }
  });
});
