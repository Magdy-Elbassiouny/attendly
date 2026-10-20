import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

if (existsSync(".env.local")) loadEnvFile(".env.local");
const required = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Setup required: add ${missing.join(", ")} to .env.local. No accounts created.`);
  process.exit(1);
}
if (!process.argv.includes("--test-project") || process.env.NODE_ENV === "production") {
  console.error(
    "Use an isolated test Supabase project and run npm run demo:seed -- --test-project.",
  );
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const client = () =>
  createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
function checked(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
const created = {
  users: [],
  department: null,
  level: null,
  term: null,
  course: null,
  session: null,
};
let complete = false;
try {
  const settings = checked(
    await service.from("system_settings").select("allowed_email_domains").single(),
  );
  const domain = settings.allowed_email_domains[0];
  if (!domain)
    throw new Error("Set system_settings.allowed_email_domains in the test database first.");
  const tag = randomBytes(5).toString("hex");
  const insert = async (table, values) =>
    checked(await service.from(table).insert(values).select("id").single()).id;
  created.department = await insert("departments", { name: `Demo Computer Science ${tag}` });
  created.level = await insert("academic_levels", { name: `Demo Level 1 ${tag}` });
  created.term = await insert("academic_terms", {
    name: `Demo Term ${tag}`,
    academic_year: "2026",
  });
  const accounts = [];
  for (const role of ["doctor", "student"]) {
    const email = `demo-${role}-${tag}@${domain}`;
    const password = `Demo-${randomBytes(15).toString("base64url")}!`;
    const { user } = checked(
      await service.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: role === "doctor" ? "دكتور تجريبي" : "طالب تجريبي",
          university_id: `DEMO-${role}-${tag}`,
          department_id: created.department,
          academic_level_id: created.level,
        },
      }),
    );
    created.users.push(user.id);
    if (role === "doctor") {
      checked(await service.from("profiles").update({ role }).eq("id", user.id));
      checked(await service.from("student_profiles").delete().eq("id", user.id));
      checked(await service.from("doctor_profiles").insert({ id: user.id }));
    }
    accounts.push({ role, email, password });
  }
  created.course = await insert("courses", {
    code: `DEMO-${tag}`,
    name: "مقرر تجريبي — مقدمة في البرمجة",
    department_id: created.department,
    academic_level_id: created.level,
    term_id: created.term,
  });
  checked(
    await service.from("doctor_course_assignments").insert({
      doctor_id: created.users[0],
      course_id: created.course,
    }),
  );
  checked(
    await service.from("course_enrollments").insert({
      student_id: created.users[1],
      course_id: created.course,
      approved: true,
    }),
  );
  const doctor = client();
  checked(await doctor.auth.signInWithPassword(accounts[0]));
  created.session = checked(
    await doctor.rpc("create_lecture", {
      p_course: created.course,
      p_title: "محاضرة تجربة الحضور",
      p_scheduled: new Date().toISOString(),
      p_duration: 60,
      p_late: 10,
    }),
  );
  checked(await doctor.auth.signOut());
  const student = client();
  checked(await student.auth.signInWithPassword(accounts[1]));
  checked(await student.auth.signOut());
  complete = true;
  console.log(
    JSON.stringify(
      {
        login: `${process.env.APP_URL || "http://127.0.0.1:3000"}/login`,
        accounts,
        courseId: created.course,
        lectureId: created.session,
      },
      null,
      2,
    ),
  );
  console.log(
    "Open each account in a separate browser profile/private window. Start the lecture as Doctor, then scan/confirm as Student. No attendance was fabricated.",
  );
} catch (error) {
  console.error(`Demo setup failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (!complete) {
    // Remove only records created by this invocation; never reset existing accounts.
    const cleanup = async (query) => {
      const { error } = await query;
      if (error) console.error(`Cleanup needs attention: ${error.message}`);
    };
    if (created.session)
      await cleanup(service.from("lecture_sessions").delete().eq("id", created.session));
    if (created.course) {
      await cleanup(service.from("course_enrollments").delete().eq("course_id", created.course));
      await cleanup(
        service.from("doctor_course_assignments").delete().eq("course_id", created.course),
      );
      await cleanup(service.from("courses").delete().eq("id", created.course));
    }
    for (const id of created.users) await cleanup(service.auth.admin.deleteUser(id));
    for (const [table, id] of [
      ["departments", created.department],
      ["academic_levels", created.level],
      ["academic_terms", created.term],
    ]) {
      if (id) await cleanup(service.from(table).delete().eq("id", id));
    }
  }
}
