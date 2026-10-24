import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { serviceClient } from "@/lib/supabase/server";
import { issueConfirmTicket, verifyConfirmTicket, verifyToken } from "@/lib/security/qr";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { deviceIdentity } from "@/lib/security/device";

/** Rejection reasons recorded as review signals (see attendance_security_events). */
const LOGGED = new Set([
  "INVALID_QR",
  "SESSION_CLOSED",
  "NOT_ENROLLED",
  "FORBIDDEN",
  "ALREADY_RECORDED",
  "DEVICE_MISMATCH",
  "DEVICE_IN_USE",
  "COURSE_ATTENDANCE_DISABLED",
  "RATE_LIMIT",
  "ACCOUNT_DEACTIVATED",
]);

export async function POST(request: Request) {
  let studentId: string | null = null,
    sessionId: string | null = null,
    preview = false;
  try {
    sameOrigin(request);
    // Identity always comes from the verified session, never from the request body.
    const { user } = await identity(["student"]);
    studentId = user.id;
    await rateLimit(`attendance:${user.id}`);
    const parsed = z
      .object({
        token: z.string().min(20).max(2048).optional(),
        ticket: z.string().min(20).max(512).optional(),
        preview: z.boolean().default(false),
      })
      .safeParse(await request.json());
    if (!parsed.success || (!parsed.data.token && !parsed.data.ticket)) throw new Error("INVALID_QR");
    preview = parsed.data.preview;
    // Preview needs a live QR code; confirm may use the ticket the preview handed out.
    const qr =
      !preview && parsed.data.ticket
        ? verifyConfirmTicket(parsed.data.ticket, user.id)
        : await verifyToken(parsed.data.token || "");
    sessionId = qr.sessionId;
    const device = await deviceIdentity(request.headers.get("user-agent"));
    const { data, error } = await serviceClient().rpc("check_in", {
      p_student: user.id,
      p_session: qr.sessionId,
      p_version: qr.version,
      p_expires: qr.expiresAt,
      p_preview: parsed.data.preview,
      p_device: device.hash,
      p_device_label: device.label,
    });
    if (error) throw new Error(error.message);
    const body = preview ? { ...(data as Record<string, unknown>), ticket: issueConfirmTicket(user.id, qr) } : data;
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const response = apiError(e);
    if (studentId) await logRejection(studentId, sessionId, response, preview);
    return response;
  }
}

/** Best effort: a failed log write must never change the student's answer. */
async function logRejection(studentId: string, sessionId: string | null, response: Response, preview: boolean) {
  try {
    const { error: code } = (await response.clone().json()) as { error?: string };
    if (!code || !LOGGED.has(code)) return;
    await serviceClient()
      .from("attendance_security_events")
      .insert({ student_id: studentId, session_id: sessionId, code, preview });
  } catch {
    // Logging is advisory only.
  }
}
