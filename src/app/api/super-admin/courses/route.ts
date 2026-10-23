import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { uuid } from "@/lib/validation/schemas";

interface EnrolledStudent {
  id: string;
  full_name: string;
  email: string;
  university_id: string | null;
  academic_level_id: string | null;
}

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
          academic_level_id: uuid.nullable().optional(),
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
          academic_level_id: parsed.academic_level_id || null,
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
          academic_level_id: uuid.nullable().optional(),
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
          academic_level_id: parsed.academic_level_id || null,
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

    if (action === "list_enrollments") {
      const parsed = z.object({ course_id: uuid }).parse(body);
      const { data, error } = await db
        .from("course_enrollments")
        .select("student_id, profiles (id, full_name, email, university_id, academic_level_id)")
        .eq("course_id", parsed.course_id)
        .eq("approved", true)
        .limit(2000);
      if (error) throw new Error("INVALID_INPUT");
      const students = (data || [])
        .map((e) => e.profiles as unknown as EnrolledStudent | null)
        .filter((p): p is EnrolledStudent => !!p)
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
      return NextResponse.json({ students });
    }

    if (action === "search_students") {
      const parsed = z.object({ course_id: uuid, q: z.string().trim().min(1).max(80) }).parse(body);
      // Characters that would break PostgREST's or() syntax are dropped from the search.
      const q = parsed.q.replace(/[,()*%\\]/g, " ").trim();
      if (!q) return NextResponse.json({ students: [] });
      const [{ data: matches, error }, { data: enrolled }] = await Promise.all([
        db
          .from("profiles")
          .select("id, full_name, email, university_id, academic_level_id")
          .eq("role", "student")
          .or(
            `full_name.ilike.%${q}%,email.ilike.%${q}%,university_id.ilike.%${q}%,phone.ilike.%${q}%`,
          )
          .order("full_name")
          .limit(30),
        db
          .from("course_enrollments")
          .select("student_id")
          .eq("course_id", parsed.course_id)
          .eq("approved", true),
      ]);
      if (error) throw new Error("INVALID_INPUT");
      const taken = new Set((enrolled || []).map((e) => e.student_id));
      return NextResponse.json({
        students: (matches || []).filter((m) => !taken.has(m.id)).slice(0, 20),
      });
    }

    if (action === "enroll_student" || action === "unenroll_student") {
      const parsed = z.object({ course_id: uuid, student_id: uuid }).parse(body);
      const { error } =
        action === "enroll_student"
          ? await db
              .from("course_enrollments")
              .upsert(
                { course_id: parsed.course_id, student_id: parsed.student_id, approved: true },
                { onConflict: "student_id,course_id" },
              )
          : await db
              .from("course_enrollments")
              .delete()
              .eq("course_id", parsed.course_id)
              .eq("student_id", parsed.student_id);
      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: action === "enroll_student" ? "STUDENT_ENROLLED" : "STUDENT_UNENROLLED",
        resource: "course_enrollments",
        resource_id: `${parsed.student_id}:${parsed.course_id}`,
        details: parsed,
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
