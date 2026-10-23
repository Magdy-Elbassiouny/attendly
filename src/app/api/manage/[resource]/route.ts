import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { adminSchemas, uuid } from "@/lib/validation/schemas";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    sameOrigin(request);
    const { resource } = await params;
    const { db, user } = await identity(
      resource === "profile"
        ? undefined
        : resource === "my_university_id"
          ? ["student"]
          : resource === "adjustments"
            ? ["doctor", "admin"]
            : ["admin"],
    );
    await rateLimit(`manage:${user.id}`, 60);
    const input = await request.json();
    if (resource === "roles") {
      const v = z
        .object({ user_id: uuid, role: z.enum(["student", "doctor", "admin"]) })
        .parse(input);
      const { error } = await db.rpc("set_user_role", { p_user: v.user_id, p_role: v.role });
      if (error) throw new Error(error.message);
    } else if (resource === "profile") {
      const v = z
        .object({ full_name: z.string().min(2).max(120), locale: z.enum(["en", "ar"]) })
        .parse(input);
      const { error } = await db.rpc("update_my_profile", {
        p_name: v.full_name,
        p_locale: v.locale,
      });
      if (error) throw new Error(error.message);
    } else if (resource === "my_university_id") {
      const v = z.object({ university_id: z.string().trim().min(2).max(40) }).parse(input);
      const { error } = await db.rpc("set_my_university_id", { p_university_id: v.university_id });
      if (error) throw new Error(error.message);
    } else if (resource === "adjustments") {
      const v = z
        .object({
          record_id: uuid,
          status: z.enum(["present", "late", "absent", "excused"]),
          reason: z.string().min(5).max(1000),
        })
        .parse(input);
      const { error } = await db.rpc("adjust_attendance", {
        p_record: v.record_id,
        p_status: v.status,
        p_reason: v.reason,
      });
      if (error) throw new Error(error.message);
    } else {
      const schema = adminSchemas[resource as keyof typeof adminSchemas];
      if (!schema) throw new Error("INVALID_INPUT");
      const v: Record<string, unknown> = schema.parse(input);
      if (
        input.id &&
        ["departments", "academic_levels", "academic_terms", "courses"].includes(resource)
      )
        v.id = uuid.parse(input.id);
      const query =
        resource === "system_settings"
          ? db.from(resource).update(v).eq("id", true)
          : db.from(resource).upsert(v);
      const { error } = await query;
      if (error) throw new Error("INVALID_INPUT");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["admin"]);
    await rateLimit(`manage:${user.id}`, 60);
    const { resource } = await params,
      input = await request.json();
    if (
      ![
        "departments",
        "academic_levels",
        "academic_terms",
        "courses",
        "doctor_course_assignments",
        "course_enrollments",
      ].includes(resource)
    )
      throw new Error("INVALID_INPUT");
    let query = db.from(resource).delete();
    if (resource === "doctor_course_assignments")
      query = query
        .eq("doctor_id", uuid.parse(input.doctor_id))
        .eq("course_id", uuid.parse(input.course_id));
    else if (resource === "course_enrollments")
      query = query
        .eq("student_id", uuid.parse(input.student_id))
        .eq("course_id", uuid.parse(input.course_id));
    else query = query.eq("id", uuid.parse(input.id));
    const { error } = await query;
    if (error) throw new Error("INVALID_INPUT");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
