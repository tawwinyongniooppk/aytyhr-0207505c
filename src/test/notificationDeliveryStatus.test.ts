/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

describe("editing notices preserves sender-owned delivery state", () => {
  it.each(["sent", "failed", "draft"])("preserves %s status when editing content", status => {
    const source = readFileSync("src/components/notifications/NotificationComposer.tsx", "utf8");
    const match = source.match(/\.update\((\{[^\n]*editingRow\.status[^\n]*\})\)/);
    if (!match) throw new Error("Missing notification update payload");
    const result = runInNewContext(`(${match[1]})`, {
      payload: { title: "Edited", status: "draft" }, editingRow: { status },
    });
    expect(result).toEqual({ title: "Edited", status });
  });
});