/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseNonNegativeInteger } from "@/lib/financialInput";

const staffSource = readFileSync("src/pages/Staff.tsx", "utf8");
const salariesSource = readFileSync("src/pages/SalariesAndBonuses.tsx", "utf8");
const migrationSource = readFileSync(".lovable/proposed-migrations/admin-staff-save-permissions.sql", "utf8");

describe("Admin Staff Setup and salary save permissions", () => {
  it("accepts zero and positive whole MMK Bonus Amounts", () => {
    expect(parseNonNegativeInteger("0")).toBe(0);
    expect(parseNonNegativeInteger("24000")).toBe(24000);
  });

  it("rejects missing, negative, fractional, and non-numeric Bonus Amounts", () => {
    for (const value of ["", "-1", "1.5", "not-a-number"]) {
      expect(parseNonNegativeInteger(value)).toBeNull();
    }
  });

  it("uses the existing attendance RPC for both roles instead of Admin's direct profile update", () => {
    const saveHandler = staffSource.slice(
      staffSource.indexOf("const handleSave = async () =>"),
      staffSource.indexOf("const handleAddStaff = async () =>"),
    );
    expect(saveHandler).toContain('await supabase.rpc("update_staff_attendance_settings"');
    expect(saveHandler).toContain('(supabase as any).rpc("update_staff_financial_settings"');
    expect(saveHandler).not.toContain('.from("profiles")');
    expect(saveHandler).not.toContain('currentUserRole === "assistant"');
  });

  it("uses the zero-safe Bonus Amount parser in both Admin salary save paths", () => {
    expect(staffSource).toContain("parseNonNegativeInteger(form.bonus)");
    expect(salariesSource).toContain("parseNonNegativeInteger(form.bonus)");
    expect(staffSource).not.toContain("const bonus = Number(form.bonus) || 0");
    expect(salariesSource).not.toContain("const bonus = Number(form.bonus) || 0");
  });

  it("limits the proposed financial RPC to Admin and the five authorized profile fields", () => {
    const financialFunction = migrationSource.slice(
      migrationSource.indexOf("CREATE OR REPLACE FUNCTION public.update_staff_financial_settings"),
      migrationSource.indexOf("REVOKE ALL ON FUNCTION public.update_staff_financial_settings"),
    );
    expect(financialFunction).toContain("public.current_user_role() IS DISTINCT FROM 'admin'");
    expect(financialFunction).toContain("WHERE id = p_staff_id");
    expect(financialFunction).toContain("AND role IN ('staff', 'assistant')");
    for (const field of [
      "base_salary",
      "late_deduction_per_minute",
      "early_deduction_per_minute",
      "partial_leave_deduction_per_minute",
      "overtime_rate_per_minute",
    ]) {
      expect(financialFunction).toContain(`${field} = p_${field}`);
    }
    expect(financialFunction).not.toContain("bonus_amount =");
    expect(financialFunction).not.toContain("role = p_");
  });

  it("adds Bonus Amount to the existing Admin-only financial guard without changing automation bypass", () => {
    const guard = migrationSource.slice(migrationSource.indexOf("CREATE OR REPLACE FUNCTION public.guard_profile_base_salary()"));
    expect(guard).toContain("IF auth.uid() IS NULL THEN RETURN NEW; END IF;");
    expect(guard).toContain("WHERE id = auth.uid() AND role = 'admin'");
    expect(guard).toContain("NEW.bonus_amount IS DISTINCT FROM OLD.bonus_amount");
  });
});
