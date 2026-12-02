/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const weeklySource = readFileSync("supabase/functions/auto-weekly-task-credit/index.ts", "utf8");
const weeklyExpressions = [...weeklySource.matchAll(/const perUnit = ([^;]+);/g)]
  .map((match) => match[1])
  .filter((expression) => expression.includes("totalBonus"));
const salarySource = readFileSync("src/pages/SalaryPage.tsx", "utf8");
const displayExpression = salarySource.match(/const perUnitBonus = ([^;]+);/)?.[1];

describe("Phase 1 floored bonus unit calculations", () => {
  for (const [label, index] of [["initial credit", 0], ["backfill", 1]] as const) {
    it(`${label} floors one quarter without changing the zero-pot guard`, () => {
      expect(weeklyExpressions).toHaveLength(2);
      const expression = weeklyExpressions[index];
      if (!expression) throw new Error(`Missing ${label} expression`);
      for (const [pot, expected] of [[10000, 2500], [10002, 2500], [10003, 2500], [3, 0], [0, 0], [-4, 0]]) {
        expect(runInNewContext(expression, { totalBonus: pot })).toBe(expected);
      }
    });
  }

  it("staff display floors one quarter without changing the zero-pot guard", () => {
    if (!displayExpression) throw new Error("Missing display expression");
    for (const [pot, expected] of [[10000, 2500], [10002, 2500], [10003, 2500], [3, 0], [0, 0], [-4, 0]]) {
      expect(runInNewContext(displayExpression, { monthlyBonusPot: pot })).toBe(expected);
    }
  });
});