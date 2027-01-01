import { describe, expect, it } from "vitest";
import { activeRecipientIds } from "../../supabase/functions/_shared/active-recipients";

describe("private notifications only target current accounts", () => {
  const client = (exists: Set<string>, fail = false) => ({
    from: () => ({ select: () => ({ in: async (_: string, ids: string[]) => ({
      data: ids.filter(id => exists.has(id)).map(id => ({ id })),
      error: fail ? new Error("lookup failed") : null,
    }) }) }),
  });
  it("removes deleted users from saved specific audiences and service sends", async () => {
    expect(await activeRecipientIds(client(new Set(["current"])), ["deleted", "current", "current"]))
      .toEqual(["current"]);
  });
  it("fails closed when account validation is unavailable", async () => {
    await expect(activeRecipientIds(client(new Set(), true), ["deleted"]))
      .rejects.toThrow("lookup failed");
  });
  it("checks all recipients across bounded batches", async () => {
    const ids = Array.from({ length: 1100 }, (_, i) => `user-${i}`);
    expect(await activeRecipientIds(client(new Set(ids)), ids)).toEqual(ids);
  });
});