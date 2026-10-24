import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { uuid } from "@/lib/validation/schemas";

/** A lecturer switches attendance (and student registration) on or off for a course they teach. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["doctor", "admin"]);
    await rateLimit(`course-attendance:${user.id}`, 30);
    const parsed = z.object({ course_id: uuid, enabled: z.boolean() }).safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_INPUT");
    const { error } = await db.rpc("set_course_attendance", {
      p_course: parsed.data.course_id,
      p_enabled: parsed.data.enabled,
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
