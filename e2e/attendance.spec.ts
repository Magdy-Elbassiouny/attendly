import { test, expect } from "@playwright/test";
// Use accounts/course provisioned in an isolated Supabase environment.
const ready = Boolean(
  process.env.E2E_DOCTOR_EMAIL &&
  process.env.E2E_STUDENT_EMAIL &&
  process.env.E2E_PASSWORD &&
  process.env.E2E_COURSE_ID,
);
test("complete lecturer → QR → student → duplicate → closed workflow", async ({ browser }) => {
  test.skip(!ready, "Requires configured Supabase and seeded test lecturer/student/course.");
  const doctorContext = await browser.newContext(),
    studentContext = await browser.newContext();
  const doctor = await doctorContext.newPage(),
    student = await studentContext.newPage();
  try {
    for (const [page, email] of [
      [doctor, process.env.E2E_DOCTOR_EMAIL!],
      [student, process.env.E2E_STUDENT_EMAIL!],
    ] as const) {
      await page.goto("/login");
      await page.getByLabel("University email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_PASSWORD!);
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page).toHaveURL(/dashboard/);
    }
    await doctor.goto("/doctor/lectures/new");
    await doctor.getByLabel("Course", { exact: true }).selectOption(process.env.E2E_COURSE_ID!);
    await doctor.getByLabel("Lecture title", { exact: true }).fill(`E2E ${Date.now()}`);
    await doctor.getByLabel("Date and time", { exact: true }).fill("2026-10-20T12:00");
    await doctor.getByRole("button", { name: "Add record", exact: true }).click();
    await expect(doctor).toHaveURL(/\/doctor\/lectures\/[0-9a-f-]+$/);
    await doctor.getByRole("button", { name: "Start attendance", exact: true }).click();
    await expect(
      doctor.getByRole("button", { name: "Close attendance", exact: true }),
    ).toBeVisible();
    const id = doctor.url().split("/").pop();
    const qr = await doctor.evaluate(async (id) => {
      const r = await fetch(`/api/lectures/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "qr" }),
      });
      return r.json();
    }, id);
    await student.goto(qr.url);
    await student.getByRole("button", { name: "Confirm attendance", exact: true }).click();
    await expect(
      student.getByRole("heading", { name: "Attendance recorded", exact: true }),
    ).toBeVisible();
    await student.reload();
    await student.getByRole("button", { name: "Confirm attendance", exact: true }).click();
    await expect(
      student.getByText("Attendance already recorded for this lecture.", { exact: true }),
    ).toBeVisible();
    doctor.on("dialog", (dialog) => dialog.accept());
    await doctor.getByRole("button", { name: "Close attendance", exact: true }).click();
    await student.reload();
    await expect(
      student.getByText("Attendance is closed or paused for this lecture.", { exact: true }),
    ).toBeVisible();
  } finally {
    await doctorContext.close();
    await studentContext.close();
  }
});
