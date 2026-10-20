import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { uuid } from "@/lib/validation/schemas";

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["super_admin"]);
    await rateLimit(`sa:courses:${user.id}`, 60);

    const body = await request.json();
    const action = String(body.action || "");

    if (action === "toggle_attendance") {
      const parsed = z.object({ course_id: uuid, enabled: z.boolean() }).parse(body);
      const { error } = await db
        .from("courses")
        .update({ attendance_enabled: parsed.enabled })
        .eq("id", parsed.course_id);
      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: parsed.enabled ? "COURSE_ATTENDANCE_ENABLED" : "COURSE_ATTENDANCE_DISABLED",
        resource: "courses",
        resource_id: parsed.course_id,
        details: { attendance_enabled: parsed.enabled },
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "create_course") {
      const parsed = z
        .object({
          code: z.string().trim().min(1).max(30),
          name: z.string().trim().min(2).max(120),
          department_id: uuid,
          academic_level_id: uuid,
          term_id: uuid,
          attendance_enabled: z.boolean().default(true),
        })
        .parse(body);

      const { data, error } = await db
        .from("courses")
        .insert({
          code: parsed.code,
          name: parsed.name,
          department_id: parsed.department_id,
          academic_level_id: parsed.academic_level_id,
          term_id: parsed.term_id,
          attendance_enabled: parsed.attendance_enabled,
        })
        .select()
        .single();

      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: "COURSE_CREATED",
        resource: "courses",
        resource_id: data.id,
        details: parsed,
      });

      return NextResponse.json(data);
    }

    if (action === "update_course") {
      const parsed = z
        .object({
          id: uuid,
          code: z.string().trim().min(1).max(30),
          name: z.string().trim().min(2).max(120),
          department_id: uuid,
          academic_level_id: uuid,
          term_id: uuid,
          attendance_enabled: z.boolean().default(true),
        })
        .parse(body);

      const { data: oldCourse } = await db.from("courses").select("*").eq("id", parsed.id).single();
      const { error } = await db
        .from("courses")
        .update({
          code: parsed.code,
          name: parsed.name,
          department_id: parsed.department_id,
          academic_level_id: parsed.academic_level_id,
          term_id: parsed.term_id,
          attendance_enabled: parsed.attendance_enabled,
        })
        .eq("id", parsed.id);

      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: "COURSE_UPDATED",
        resource: "courses",
        resource_id: parsed.id,
        details: { old: oldCourse, updated: parsed },
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "delete_course") {
      const parsed = z.object({ id: uuid }).parse(body);
      const { error } = await db.from("courses").delete().eq("id", parsed.id);
      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: "COURSE_DELETED",
        resource: "courses",
        resource_id: parsed.id,
        details: { id: parsed.id },
      });

      return NextResponse.json({ ok: true });
    }

    throw new Error("INVALID_INPUT");
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
