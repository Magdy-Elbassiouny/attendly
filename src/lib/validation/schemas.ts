import { z } from "zod";
export const uuid = z.string().uuid();
/** Mobile number: spaces and dashes are ignored; 8–15 digits with an optional leading +. */
export const phone = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^\+?[0-9]{8,15}$/));
export const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
  next: z.string().optional(),
});
export const registerSchema = z
  .object({
    full_name: z.string().trim().min(2).max(120),
    // Optional at sign-up: students can add it later from their account.
    university_id: z
      .string()
      .trim()
      .refine((v) => v === "" || (v.length >= 2 && v.length <= 40))
      .optional(),
    phone,
    email: z.email(),
    password: z.string().min(12).max(128),
    confirm_password: z.string(),
    department_id: uuid,
    academic_level_id: uuid,
  })
  .refine((v) => v.password === v.confirm_password, {
    path: ["confirm_password"],
    message: "PASSWORD_MISMATCH",
  });
export const lectureSchema = z
  .object({
    course_id: uuid,
    title: z.string().trim().min(1).max(200),
    scheduled_at: z.iso.datetime({ offset: true }),
    duration_minutes: z.coerce.number().int().min(1).max(480),
    late_after_minutes: z.coerce.number().int().min(0).max(480),
    kind: z.enum(["lecture", "section"]).default("lecture"),
  })
  .refine((v) => v.late_after_minutes <= v.duration_minutes);
/** A week's lecture with one time slot per group; students check in once in any slot. */
export const lectureWeekSchema = z
  .object({
    course_id: uuid,
    kind: z.enum(["lecture", "section"]).default("lecture"),
    week_number: z.coerce.number().int().min(1).max(60),
    slots: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(200),
          scheduled_at: z.iso.datetime({ offset: true }),
        }),
      )
      .min(1)
      .max(12),
    duration_minutes: z.coerce.number().int().min(1).max(480),
    late_after_minutes: z.coerce.number().int().min(0).max(480),
    room: z.string().trim().max(80).optional(),
    description: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.late_after_minutes <= v.duration_minutes);
/** A weekly recurring schedule; dates and start time are in the university timezone. */
export const seriesSchema = z
  .object({
    course_id: uuid,
    kind: z.enum(["lecture", "section"]).default("lecture"),
    title: z.string().trim().min(1).max(160),
    weekdays: z.array(z.coerce.number().int().min(0).max(6)).min(1).max(7),
    start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    duration_minutes: z.coerce.number().int().min(1).max(480),
    late_after_minutes: z.coerce.number().int().min(0).max(480),
    room: z.string().trim().max(80).optional(),
    description: z.string().trim().max(1000).optional(),
    starts_on: z.iso.date(),
    ends_on: z.iso.date(),
  })
  .refine((v) => v.late_after_minutes <= v.duration_minutes && v.ends_on >= v.starts_on);
/** Editing a scheduled lecture: only this one, or this and the following ones of its series. */
export const lectureUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    scheduled_at: z.iso.datetime({ offset: true }),
    duration_minutes: z.coerce.number().int().min(1).max(480),
    late_after_minutes: z.coerce.number().int().min(0).max(480),
    room: z.string().trim().max(80).optional(),
    description: z.string().trim().max(1000).optional(),
    scope: z.enum(["one", "following"]).default("one"),
  })
  .refine((v) => v.late_after_minutes <= v.duration_minutes);
export const adminSchemas = {
  departments: z.object({ name: z.string().trim().min(2).max(120), name_en: z.string().trim().max(120).optional().transform((v) => (v === undefined ? undefined : v || null)), }),
  academic_levels: z.object({ name: z.string().trim().min(1).max(120), name_en: z.string().trim().max(120).optional().transform((v) => (v === undefined ? undefined : v || null)), }),
  academic_terms: z.object({
    name: z.string().min(1).max(120),
    name_en: z.string().trim().max(120).optional().transform((v) => (v === undefined ? undefined : v || null)),
    academic_year: z.string().min(4).max(20),
  }),
  courses: z.object({
    code: z.string().min(1).max(30),
    name: z.string().min(2).max(120),
    department_id: uuid,
    academic_level_id: uuid,
    term_id: uuid,
    attendance_enabled: z
      .preprocess((v) => (v === "true" || v === true ? true : false), z.boolean())
      .optional(),
  }),
  doctor_course_assignments: z.object({ doctor_id: uuid, course_id: uuid }),
  course_enrollments: z.object({
    student_id: uuid,
    course_id: uuid,
    approved: z.preprocess(
      (v) => (v === "true" ? true : v === "false" ? false : v),
      z.boolean().default(true),
    ),
  }),
  system_settings: z.object({
    university_name: z.string().min(2).max(120),
    timezone: z.string().refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }),
    qr_ttl_seconds: z.coerce.number().int().min(15).max(120),
    default_session_duration_minutes: z.coerce.number().int().min(15).max(300).optional(),
    default_late_threshold_minutes: z.coerce.number().int().min(1).max(60).optional(),
    low_attendance_threshold: z.coerce.number().int().min(1).max(100).optional(),
    registration_enabled: z
      .preprocess((v) => (v === "true" || v === true ? true : false), z.boolean())
      .optional(),
    brand_name: z.string().min(2).max(60).optional(),
    course_attendance_default: z
      .preprocess((v) => (v === "true" || v === true ? true : false), z.boolean())
      .optional(),
    allowed_email_domains: z
      .string()
      .min(3)
      .transform((v) =>
        v
          .toLowerCase()
          .split(",")
          .map((s) => s.trim()),
      )
      .pipe(
        z
          .array(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/))
          .min(1)
          .max(30),
      ),
  }),
};
