import { describe, expect, it } from "vitest";
import { freshNotificationBanner, notificationBannerPath, NOTIFICATION_BANNER_TTL_SECONDS } from "../../supabase/functions/_shared/notification-banner";

const origin = "https://storage.example.test";
const oldLink = `${origin}/storage/v1/object/sign/notification-banners/staff/photo.png?token=expired-test-only`;
describe("notification images use short-lived links renewed before use", () => {
  it("caps new preview and delivery links at one hour", () => {
    expect(NOTIFICATION_BANNER_TTL_SECONDS).toBe(3600);
  });
  it("refreshes expired saved draft links without reading the old token", async () => {
    let received: unknown[] = [];
    const client = { storage: { from: (bucket: string) => ({ createSignedUrl: async (path: string, ttl: number) => {
      received = [bucket,path,ttl];
      return { data: { signedUrl: "fresh-test-link" }, error: null };
    } }) } };
    expect(await freshNotificationBanner(client,oldLink,origin)).toBe("fresh-test-link");
    expect(received).toEqual(["notification-banners","staff/photo.png",3600]);
  });
  it("preserves unrelated externally hosted images without sending them to storage", async () => {
    const client = { storage: { from: () => { throw new Error("must not be called"); } } };
    expect(await freshNotificationBanner(client,"https://images.example.test/photo.png",origin))
      .toBe("https://images.example.test/photo.png");
  });
  it("fails safely when renewal is refused", async () => {
    const client = { storage: { from: () => ({ createSignedUrl: async () => ({ data: null,error: new Error("private") }) }) } };
    await expect(freshNotificationBanner(client,oldLink,origin)).rejects.toThrow("Notification image is unavailable");
  });
  it.each(["https://other.example.test/storage/v1/object/sign/notification-banners/staff/photo.png", `${origin}/storage/v1/object/sign/notification-banners/staff/%2E%2E/photo.png`, "not-a-url"])("does not sign foreign or unsafe paths", value => {
    expect(notificationBannerPath(value,origin)).toBeNull();
  });
});