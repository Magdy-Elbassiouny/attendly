import { NextResponse } from "next/server";
import { identity } from "@/lib/auth/session";
import { lectureSchema } from "@/lib/validation/schemas";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["doctor", "admin"]);
    await rateLimit(`lecture:${user.id}`);
    const parsed = lectureSchema.safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_INPUT");
    const v = parsed.data;
    const { data, error } = await db.rpc("create_lecture", {
      p_course: v.course_id,
      p_title: v.title,
      p_scheduled: v.scheduled_at,
      p_duration: v.duration_minutes,
      p_late: v.late_after_minutes,
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ id: data });
  } catch (e) {
    return apiError(e);
  }
}
