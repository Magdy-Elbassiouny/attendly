import { describe, it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
const enabled = Boolean(
  process.env.TEST_SUPABASE_URL &&
  process.env.TEST_SUPABASE_SERVICE_ROLE_KEY &&
  process.env.TEST_SUPABASE_PUBLISHABLE_KEY,
);
describe.skipIf(!enabled)("isolated Supabase integration", () => {
  it("uses real Auth, RLS, server RPCs and concurrent connections", async () => {
    const url = process.env.TEST_SUPABASE_URL!,
      service = createClient(url, process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!, {
        auth: { persistSession: false },
      }),
      client = () =>
        createClient(url, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, {
          auth: { persistSession: false },
        });
    const suffix = crypto.randomUUID(),
      password = `Test-${suffix}!`,
      ids: string[] = [];
    let course: string | undefined,
      department: string | undefined,
      level: string | undefined,
      term: string | undefined,
      session: string | undefined;
    const { data: originalSettings } = await service
      .from("system_settings")
      .select("allowed_email_domains")
      .single();
    if (!originalSettings)
      throw new Error("Apply all migrations to the isolated test project first.");
    try {
      await service
        .from("system_settings")
        .update({
          allowed_email_domains: [
            ...new Set([...originalSettings.allowed_email_domains, "example.edu"]),
          ],
        })
        .eq("id", true);
      for (const role of ["doctor", "student"]) {
        const { data, error } = await service.auth.admin.createUser({
          email: `${role}-${suffix}@example.edu`,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: `Integration ${role}`,
            university_id: `${role}-${suffix.slice(0, 20)}`,
          },
        });
        expect(error).toBeNull();
        ids.push(data.user!.id);
      }
      expect(
        (await service.from("profiles").update({ role: "doctor" }).eq("id", ids[0])).error,
      ).toBeNull();
      const d = await service.from("departments").insert({ name: suffix }).select().single();
      department = d.data.id;
      const l = await service.from("academic_levels").insert({ name: suffix }).select().single();
      level = l.data.id;
      const t = await service
        .from("academic_terms")
        .insert({ name: suffix, academic_year: "2026" })
        .select()
        .single();
      term = t.data.id;
      const c = await service
        .from("courses")
        .insert({
          code: suffix,
          name: "Integration course",
          department_id: department,
          academic_level_id: level,
          term_id: term,
        })
        .select()
        .single();
      course = c.data.id;
      await service
        .from("doctor_course_assignments")
        .insert({ doctor_id: ids[0], course_id: course });
      await service.from("course_enrollments").insert({ student_id: ids[1], course_id: course });
      const doctor = client(),
        student = client();
      expect(
        (await doctor.auth.signInWithPassword({ email: `doctor-${suffix}@example.edu`, password }))
          .error,
      ).toBeNull();
      expect(
        (
          await student.auth.signInWithPassword({
            email: `student-${suffix}@example.edu`,
            password,
          })
        ).error,
      ).toBeNull();
      const lecture = await doctor.rpc("create_lecture", {
        p_course: course,
        p_title: "Integration lecture",
        p_scheduled: new Date().toISOString(),
        p_duration: 60,
        p_late: 10,
      });
      expect(lecture.error).toBeNull();
      session = lecture.data;
      expect(
        (await doctor.rpc("transition_session", { p_session: session, p_action: "start" })).error,
      ).toBeNull();
      const args = {
        p_student: ids[1],
        p_session: session,
        p_version: 1,
        p_expires: new Date(Date.now() + 30000).toISOString(),
      };
      expect((await student.rpc("check_in", args)).error).not.toBeNull();
      const results = await Promise.all(
        Array.from({ length: 8 }, () => service.rpc("check_in", args)),
      );
      expect(results.filter((r) => !r.error)).toHaveLength(1);
      expect(results.filter((r) => r.error?.message.includes("ALREADY_RECORDED"))).toHaveLength(7);
      expect(
        (await student.from("attendance_records").select("*").eq("session_id", session)).data,
      ).toHaveLength(1);
      expect(
        (await doctor.rpc("transition_session", { p_session: session, p_action: "close" })).error,
      ).toBeNull();
      expect((await service.rpc("check_in", args)).error?.message).toContain("SESSION_CLOSED");
      await student.auth.signOut();
      expect((await student.auth.getUser()).data.user).toBeNull();
    } finally {
      await service.from("system_settings").update(originalSettings).eq("id", true);
      if (session) {
        await service.from("attendance_records").delete().eq("session_id", session);
        await service.from("session_roster").delete().eq("session_id", session);
        await service.from("lecture_sessions").delete().eq("id", session);
      }
      if (course) {
        await service.from("course_enrollments").delete().eq("course_id", course);
        await service.from("doctor_course_assignments").delete().eq("course_id", course);
        await service.from("courses").delete().eq("id", course);
      }
      for (const [table, id] of [
        ["departments", department],
        ["academic_levels", level],
        ["academic_terms", term],
      ])
        if (id) await service.from(table!).delete().eq("id", id);
      for (const id of ids) await service.auth.admin.deleteUser(id);
    }
  }, 60000);
});
