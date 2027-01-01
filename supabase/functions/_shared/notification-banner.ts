// Pure storage helpers shared by the composer and dispatcher; no server secrets.
export const NOTIFICATION_BANNER_TTL_SECONDS = 60 * 60;

export function notificationBannerPath(value: string, storageOrigin: string): string | null {
  try {
    // URL parsing normalizes encoded dot segments, so reject them beforehand.
    const rawPath = decodeURIComponent(value.split(/[?#]/, 1)[0]);
    if (rawPath.split(/[\/\\]/).some(part => part === "." || part === "..")) return null;
    const url = new URL(value);
    if (url.origin !== new URL(storageOrigin).origin) return null;
    const prefix = "/storage/v1/object/sign/notification-banners/";
    if (!url.pathname.startsWith(prefix)) return null;
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    if (!path || path.split("/").some(part => !part || part === "." || part === "..")) return null;
    return path;
  } catch { return null; }
}

export async function freshNotificationBanner(
  client: { storage: { from: (bucket: string) => any } }, value: string | null, storageOrigin: string,
): Promise<string | null> {
  if (!value) return null;
  const path = notificationBannerPath(value, storageOrigin);
  if (!path) return value; // External images retain their existing behaviour.
  const { data, error } = await client.storage.from("notification-banners")
    .createSignedUrl(path, NOTIFICATION_BANNER_TTL_SECONDS);
  if (error || !data?.signedUrl) throw new Error("Notification image is unavailable");
  return data.signedUrl;
}