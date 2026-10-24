import { NextResponse } from "next/server";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { seriesSchema } from "@/lib/validation/schemas";

/** A lecturer creates a weekly recurring schedule; the database generates its lectures. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user, profile } = await identity(["doctor", "assistant", "admin"]);
    await rateLimit(`series:${user.id}`, 20);
    const parsed = seriesSchema.safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_INPUT");
    const v = parsed.data;
    const { data, error } = await db.rpc("create_lecture_series", {
      p_course: v.course_id,
      p_title: v.title,
      p_weekdays: [...new Set(v.weekdays)],
      p_start: v.start_time,
      p_duration: v.duration_minutes,
      p_late: v.late_after_minutes,
      p_room: v.room || null,
      p_description: v.description || null,
      p_starts: v.starts_on,
      p_ends: v.ends_on,
      p_kind: profile.role === "assistant" ? "section" : v.kind,
    });
    if (error) throw new Error(error.message);
    return NextResponse.json({ id: data });
  } catch (e) {
    return apiError(e);
  }
}
