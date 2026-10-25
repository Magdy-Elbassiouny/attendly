import { NextResponse } from "next/server";
import { z } from "zod";
import { identity } from "@/lib/auth/session";
import { apiError, sameOrigin, rateLimit } from "@/lib/security/http";
import { phone, uuid } from "@/lib/validation/schemas";
import { serviceClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { db, user } = await identity(["super_admin"]);
    await rateLimit(`sa:users:${user.id}`, 60);

    const body = await request.json();
    const action = String(body.action || "");

    if (action === "create_doctor") {
      const parsed = z
        .object({
          full_name: z.string().trim().min(2).max(120),
          email: z.email().trim().toLowerCase(),
          phone,
          department_id: uuid.nullable().optional(),
          password: z.string().min(12).max(128),
          // Lecturer, teaching assistant or student: separate account types, never more than one.
          role: z.enum(["doctor", "assistant", "student"]).default("doctor"),
          // Students only.
          university_id: z.string().trim().min(2).max(40).optional(),
          academic_level_id: uuid.nullable().optional(),
        })
        .parse(body);

      // Same domain policy the signup trigger enforces; checked first for a clear error.
      const { data: settings } = await db
        .from("system_settings")
        .select("allowed_email_domains")
        .eq("id", true)
        .single();
      const domain = parsed.email.split("@")[1];
      if (!(settings?.allowed_email_domains || []).includes(domain)) {
        throw new Error("EMAIL_DOMAIN_NOT_ALLOWED");
      }

      const admin = serviceClient();
      const student = parsed.role === "student";
      if (student && parsed.university_id) {
        const { count } = await admin
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("university_id", parsed.university_id);
        if (count) throw new Error("UNIVERSITY_ID_TAKEN");
      }
      // A short-lived grant for this exact email lets the staff account through while student
      // self-registration is closed; the signup trigger consumes it.
      const { error: grantError } = await admin
        .from("staff_signup_grants")
        .upsert({ email: parsed.email, expires_at: new Date(Date.now() + 5 * 60_000).toISOString() });
      if (grantError) throw new Error("SERVER_ERROR");
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: parsed.email,
        password: parsed.password,
        email_confirm: true,
        user_metadata: {
          full_name: parsed.full_name,
          phone: parsed.phone,
          ...(parsed.department_id ? { department_id: parsed.department_id } : {}),
          ...(student && parsed.university_id ? { university_id: parsed.university_id } : {}),
          ...(student && parsed.academic_level_id ? { academic_level_id: parsed.academic_level_id } : {}),
        },
      });
      await admin.from("staff_signup_grants").delete().eq("email", parsed.email);
      if (createError || !created.user) {
        console.error("create staff account failed:", createError?.message);
        throw new Error(
          /already|registered|exists/i.test(createError?.message || "") ? "EMAIL_EXISTS" : "INVALID_INPUT",
        );
      }

      // New accounts start as students; staff are promoted through the audited role function,
      // and the account is removed again if that fails.
      if (!student) {
        const { error: roleError } = await db.rpc("set_user_role", {
          p_user: created.user.id,
          p_role: parsed.role,
        });
        if (roleError) {
          await admin.auth.admin.deleteUser(created.user.id);
          throw new Error(roleError.message);
        }
      }

      // audit_logs has no client insert policy; the trusted server writes it.
      await admin.from("audit_logs").insert({
        actor_id: user.id,
        action: student ? "STUDENT_CREATED" : parsed.role === "assistant" ? "ASSISTANT_CREATED" : "DOCTOR_CREATED",
        resource: "profiles",
        resource_id: created.user.id,
        details: { email: parsed.email, full_name: parsed.full_name },
      });

      return NextResponse.json({ ok: true, id: created.user.id });
    }

    if (action === "toggle_active") {
      const parsed = z.object({ user_id: uuid, active: z.boolean() }).parse(body);
      const { error } = await db.rpc("toggle_user_active", {
        p_user: parsed.user_id,
        p_active: parsed.active,
      });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }

    if (action === "set_role") {
      const parsed = z
        .object({
          user_id: uuid,
          role: z.enum(["student", "doctor", "assistant", "admin", "super_admin"]),
        })
        .parse(body);
      const { error } = await db.rpc("set_user_role", {
        p_user: parsed.user_id,
        p_role: parsed.role,
      });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }

    if (action === "update_profile") {
      const parsed = z
        .object({
          user_id: uuid,
          full_name: z.string().trim().min(2).max(120),
          university_id: z.string().trim().min(2).max(40).optional(),
          phone: phone.or(z.literal("")).optional(),
          department_id: uuid.nullable().optional(),
          academic_level_id: uuid.nullable().optional(),
        })
        .parse(body);

      // Only the fields sent are changed; the database function validates and audits the edit.
      const changes: Record<string, string | null> = { full_name: parsed.full_name };
      if (parsed.university_id !== undefined) changes.university_id = parsed.university_id;
      if (parsed.phone !== undefined) changes.phone = parsed.phone || null;
      if (parsed.department_id !== undefined) changes.department_id = parsed.department_id || null;
      if (parsed.academic_level_id !== undefined) changes.academic_level_id = parsed.academic_level_id || null;
      const { error } = await db.rpc("admin_update_profile", { p_user: parsed.user_id, p_changes: changes });
      if (error) throw new Error(error.message);

      return NextResponse.json({ ok: true });
    }

    if (action === "set_password") {
      const parsed = z
        .object({ user_id: uuid, password: z.string().min(12).max(128) })
        .parse(body);
      // Only lecturer and assistant accounts: students reset their own password by email.
      const { data: target } = await db
        .from("profiles")
        .select("role, email")
        .eq("id", parsed.user_id)
        .single();
      if (!target || (target.role !== "doctor" && target.role !== "assistant")) throw new Error("FORBIDDEN");

      const { error } = await serviceClient().auth.admin.updateUserById(parsed.user_id, {
        password: parsed.password,
      });
      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: "PASSWORD_SET_BY_ADMIN",
        resource: "profiles",
        resource_id: parsed.user_id,
        details: { email: target.email },
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "reset_device") {
      const parsed = z.object({ user_id: uuid }).parse(body);
      const { error } = await db.rpc("reset_student_device", { p_student: parsed.user_id });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }

    if (action === "decide_device_request") {
      const parsed = z.object({ request_id: uuid, approve: z.boolean() }).parse(body);
      const { error } = await db.rpc("decide_device_request", {
        p_request: parsed.request_id,
        p_approve: parsed.approve,
      });
      if (error) throw new Error(error.message);
      return NextResponse.json({ ok: true });
    }

    if (action === "assign_doctor_course") {
      const parsed = z
        .object({ doctor_id: uuid, course_id: uuid, role: z.enum(["doctor", "assistant"]).default("doctor") })
        .parse(body);
      const { error } =
        parsed.role === "assistant"
          ? await db.from("course_assistants").insert({ assistant_id: parsed.doctor_id, course_id: parsed.course_id })
          : await db.from("doctor_course_assignments").insert({ doctor_id: parsed.doctor_id, course_id: parsed.course_id });
      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: parsed.role === "assistant" ? "ASSISTANT_ASSIGNED" : "DOCTOR_ASSIGNED",
        resource: parsed.role === "assistant" ? "course_assistants" : "doctor_course_assignments",
        resource_id: `${parsed.doctor_id}:${parsed.course_id}`,
        details: parsed,
      });

      return NextResponse.json({ ok: true });
    }

    if (action === "remove_doctor_course") {
      const parsed = z
        .object({ doctor_id: uuid, course_id: uuid, role: z.enum(["doctor", "assistant"]).default("doctor") })
        .parse(body);
      const { error } =
        parsed.role === "assistant"
          ? await db.from("course_assistants").delete().eq("assistant_id", parsed.doctor_id).eq("course_id", parsed.course_id)
          : await db.from("doctor_course_assignments").delete().eq("doctor_id", parsed.doctor_id).eq("course_id", parsed.course_id);
      if (error) throw new Error("INVALID_INPUT");

      await db.from("audit_logs").insert({
        actor_id: user.id,
        action: parsed.role === "assistant" ? "ASSISTANT_REMOVED" : "DOCTOR_REMOVED",
        resource: parsed.role === "assistant" ? "course_assistants" : "doctor_course_assignments",
        resource_id: `${parsed.doctor_id}:${parsed.course_id}`,
        details: parsed,
      });

      return NextResponse.json({ ok: true });
    }

    throw new Error("INVALID_INPUT");
  } catch (e) {
    return apiError(e instanceof z.ZodError ? new Error("INVALID_INPUT") : e);
  }
}
