export const INSTAGRAM_SHORTCODE_REGEX = /^[A-Za-z0-9_-]{5,40}$/;

const INSTAGRAM_MEDIA_HOSTS = [".cdninstagram.com", ".fbcdn.net"];

export function decodeJsonString(value: string): string | null {
  try {
    const decoded = JSON.parse(`"${value}"`) as unknown;
    if (typeof decoded !== "string") return null;
    return decoded
      .replace(/\\\//g, "/")
      .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      );
  } catch {
    return null;
  }
}

export function isInstagramCdnUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return (
      host === "cdninstagram.com" ||
      host === "fbcdn.net" ||
      INSTAGRAM_MEDIA_HOSTS.some((suffix) => host.endsWith(suffix))
    );
  } catch {
    return false;
  }
}

export function allowedInstagramMediaUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !isInstagramCdnUrl(url.toString())) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}
