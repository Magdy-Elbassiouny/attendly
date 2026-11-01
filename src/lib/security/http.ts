import { NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase/server";
import { createHash } from "node:crypto";
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const appOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : null;
  const requestOrigin = new URL(request.url).origin;
  const hostOrigins = host ? [`http://${host}`, `https://${host}`] : [];

  if (origin && (origin === appOrigin || origin === requestOrigin || hostOrigins.includes(origin))) {
    return;
  }
  // Browsers omit Origin on same-origin GET/HEAD (fetches and download links) but always
  // send the unforgeable Sec-Fetch-Site header, so reads remain bound to this site.
  if (
    !origin &&
    ["GET", "HEAD"].includes(request.method) &&
    request.headers.get("sec-fetch-site") === "same-origin"
  )
    return;
  throw new Error("FORBIDDEN");
}
export async function rateLimit(key: string, limit = 30) {
  const { data, error } = await serviceClient().rpc("take_rate_limit", {
    p_key: createHash("sha256").update(key).digest("hex"),
    p_limit: limit,
  });
  if (error) throw new Error("SERVER_ERROR");
  if (!data) throw new Error("RATE_LIMIT");
}
const codes = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "INVALID_QR",
  "SESSION_CLOSED",
  "NOT_ENROLLED",
  "ALREADY_RECORDED",
  "RATE_LIMIT",
  "SETUP_REQUIRED",
  "INVALID_INPUT",
  "INVALID_TRANSITION",
  "COURSE_ATTENDANCE_DISABLED",
  "ACCOUNT_DEACTIVATED",
  "REGISTRATION_DISABLED",
  "EMAIL_DOMAIN_NOT_ALLOWED",
  "UNIVERSITY_EMAIL_REQUIRED",
  "EMAIL_EXISTS",
  "ACCOUNT_CREATED_SIGN_IN",
  "UNIVERSITY_ID_TAKEN",
  "DEVICE_MISMATCH",
  "DEVICE_IN_USE",
  "ENROLLMENT_CLOSED",
  "EMAIL_RATE_LIMIT",
  "EMAIL_SEND_FAILED",
  "EMAIL_NOT_CONFIRMED",
  "LINK_EXPIRED",
  "LINK_INVALID",
];
export function apiError(error: unknown) {
  const message = error instanceof Error ? error.message : "SERVER_ERROR";
  // Exact match first: some codes contain others (EMAIL_RATE_LIMIT contains RATE_LIMIT).
  const code = codes.find((c) => message === c) || codes.find((c) => message.includes(c)) || "SERVER_ERROR";
  return NextResponse.json(
    { error: code },
    {
      status:
        code === "UNAUTHENTICATED"
          ? 401
          : code === "FORBIDDEN" || code === "ACCOUNT_DEACTIVATED"
            ? 403
            : code === "RATE_LIMIT" || code === "EMAIL_RATE_LIMIT"
              ? 429
              : code === "SERVER_ERROR" || code === "SETUP_REQUIRED"
                ? 503
                : 400,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
