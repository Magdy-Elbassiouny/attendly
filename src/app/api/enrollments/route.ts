import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { uuid } from "@/lib/validation/schemas";

/** A student enrolls themselves in a course whose registration is open. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["student"]);
    await rateLimit(`self-enroll:${user.id}`, 20);
    const parsed = z.object({ course_id: uuid }).safeParse(await request.json());
    if (!parsed.success) throw new Error("INVALID_INPUT");
    const { error } = await db.rpc("self_enroll", { p_course: parsed.data.course_id });
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
