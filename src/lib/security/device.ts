import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE = "attendx_device";

/**
 * The browser's device id: a random value kept in an httpOnly cookie, created on first use.
 * Only its SHA-256 hash reaches the database, so a leaked row can't be replayed as a cookie.
 */
export async function deviceIdentity(userAgent: string | null) {
  const jar = await cookies();
  let id = jar.get(COOKIE)?.value;
  if (!id || !/^[A-Za-z0-9_-]{32,64}$/.test(id)) {
    id = randomBytes(32).toString("base64url");
    jar.set(COOKIE, id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 400,
    });
  }
  return { hash: createHash("sha256").update(id).digest("hex"), label: deviceLabel(userAgent) };
}

/** A short human label such as "Android · Chrome" for the admin's students page. */
export function deviceLabel(ua: string | null) {
  if (!ua) return null;
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : "Device";
  const browser = /EdgA?\//.test(ua)
    ? "Edge"
    : /SamsungBrowser\//.test(ua)
      ? "Samsung Internet"
      : /OPR\//.test(ua)
        ? "Opera"
        : /Firefox\/|FxiOS\//.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Browser";
  return `${os} · ${browser}`;
}
