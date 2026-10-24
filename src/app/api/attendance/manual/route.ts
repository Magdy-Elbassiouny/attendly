import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { uuid } from "@/lib/validation/schemas";

/** A lecturer records a student's attendance by hand, with a reason (no internet, phone or account problems). */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["doctor", "assistant", "admin"]);
    await rateLimit(`manual-check-in:${user.id}`, 120);
    const parsed = z
      .object({
        session_id: uuid,
        student_id: uuid,
        status: z.enum(["present", "late"]),
        reason: z.string().trim().min(5).max(500),
      })
      .safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_INPUT");
    const v = parsed.data;
    const { error } = await db.rpc("manual_check_in", {
      p_session: v.session_id,
      p_student: v.student_id,
      p_status: v.status,
      p_reason: v.reason,
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
