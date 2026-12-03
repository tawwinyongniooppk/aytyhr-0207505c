/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const attendanceSource = readFileSync("supabase/functions/apply-attendance-deduction/index.ts", "utf8");
const checkoutSource = readFileSync("supabase/functions/auto-checkout/index.ts", "utf8");
const weeklySource = readFileSync("supabase/functions/auto-weekly-task-credit/index.ts", "utf8");
const migrationSource = readFileSync(".lovable/proposed-migrations/phase2-bonus-persistence.sql", "utf8");

function insertPayload(source: string, userExpression: string): string {
  const escapedUser = userExpression.replace(".", "\\.");
  const match = source.match(new RegExp(
    `\\.insert\\(\\s*(\\{\\s*user_id: ${escapedUser},[\\s\\S]*?bonus: profile\\.bonus_amount,?\\s*\\})\\s*\\)`,
  ));
  if (!match?.[1]) throw new Error(`Missing fallback salary insert for ${userExpression}`);
  return match[1];
}

describe("Phase 2 fallback salary creation", () => {
  it("attendance deduction creates a missing salary with the configured bonus, including zero", () => {
    const payload = insertPayload(attendanceSource, "user.id");
    for (const bonusAmount of [24000, 0]) {
      const result = runInNewContext(`(${payload})`, {
        user: { id: "staff-1" },
        monthStart: "2026-12-01",
        baseSalary: 300000,
        profile: { bonus_amount: bonusAmount },
      });
      expect(result).toMatchObject({
        user_id: "staff-1",
        month: "2026-12-01",
        base_salary: 300000,
        current_salary: 300000,
        total_deductions: 0,
        bonus: bonusAmount,
      });
    }
  });

  it("attendance deduction does not replace an unavailable bonus with zero", () => {
    expect(attendanceSource).toContain('if (profileErr || !profile) throw profileErr ?? new Error("Bonus configuration unavailable")');
    expect(insertPayload(attendanceSource, "user.id")).toContain("bonus: profile.bonus_amount");
    expect(insertPayload(attendanceSource, "user.id")).not.toMatch(/bonus:.*(?:\?\?|\|\|)\s*0/);
  });

  it("auto checkout creates a missing salary with the configured bonus, including zero", () => {
    const payload = insertPayload(checkoutSource, "att.user_id");
    for (const bonusAmount of [18000, 0]) {
      const result = runInNewContext(`(${payload})`, {
        att: { user_id: "staff-2" },
        monthStart: "2026-12-01",
        baseSalary: 360000,
        profile: { bonus_amount: bonusAmount },
      });
      expect(result).toMatchObject({
        user_id: "staff-2",
        month: "2026-12-01",
        base_salary: 360000,
        current_salary: 360000,
        total_deductions: 0,
        bonus: bonusAmount,
      });
    }
  });

  it("auto checkout stops when the configured bonus is unavailable", () => {
    expect(checkoutSource).toContain('if (!profile || profile.bonus_amount == null) throw new Error("Bonus configuration unavailable")');
    expect(insertPayload(checkoutSource, "att.user_id")).not.toMatch(/bonus:.*(?:\?\?|\|\|)\s*0/);
  });

  it("weekly credit uses configuration only for absent salary rows and preserves an existing zero", () => {
    const initialization = weeklySource.match(/const bonusByUser = new Map<string, number>\([^\n]+;/);
    const overlay = weeklySource.match(/for \(const r of \(salRows[\s\S]*?bonusByUser\.set\(r\.user_id, Number\(r\.bonus \?\? 0\)\);\s*\}/);
    if (!initialization?.[0] || !overlay?.[0]) throw new Error("Missing weekly bonus fallback logic");

    const executableInitialization = initialization[0].replace("new Map<string, number>", "new Map");
    const executableOverlay = overlay[0].replace("salRows as { user_id: string; bonus: number | null }[]", "salRows");
    const result = runInNewContext(`
      ${executableInitialization}
      ${executableOverlay}
      Object.fromEntries(bonusByUser);
    `, {
      staffList: [
        { id: "missing-row", bonus_amount: 20000 },
        { id: "existing-zero", bonus_amount: 20000 },
        { id: "existing-value", bonus_amount: 20000 },
      ],
      salRows: [
        { user_id: "existing-zero", bonus: 0 },
        { user_id: "existing-value", bonus: 16000 },
      ],
    });
    expect(result).toEqual({ "missing-row": 20000, "existing-zero": 0, "existing-value": 16000 });
  });

  it("proposed unpaid-leave and monthly-seed fallbacks use configuration without coercing null to zero", () => {
    const unpaidLeave = migrationSource.slice(
      migrationSource.indexOf("CREATE OR REPLACE FUNCTION public.apply_unpaid_leave_salary()"),
      migrationSource.indexOf("-- 2)"),
    );
    expect(unpaidLeave).toContain("SELECT base_salary, bonus_amount INTO v_base, v_bonus");
    expect(unpaidLeave).toContain("IF v_bonus IS NULL THEN RAISE EXCEPTION 'Bonus configuration unavailable'; END IF;");
    expect(unpaidLeave).toMatch(/INSERT INTO public\.salaries \([^)]*bonus\)\s*VALUES \([^;]*v_bonus\);/);

    const seeding = migrationSource.slice(
      migrationSource.indexOf("CREATE OR REPLACE FUNCTION public.seed_monthly_salaries(p_month date)"),
      migrationSource.indexOf("-- 4)"),
    );
    expect(seeding).toContain("COALESCE(p.bonus_amount, 0)");
    expect(seeding).not.toContain("prev.bonus");
  });
});
