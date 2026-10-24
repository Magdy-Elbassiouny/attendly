import { describe, it, expect } from "vitest";
import { classifyAttendance, attendancePercentage } from "@/features/attendance/policy";
import { registerSchema, lectureSchema } from "@/lib/validation/schemas";
import { CONFIRM_GRACE, issueConfirmTicket, issueToken, verifyConfirmTicket, verifyToken } from "@/lib/security/qr";
import { en, ar } from "@/i18n/messages";
describe("attendance policy", () => {
  it("counts Late and excludes Excused", () =>
    expect(attendancePercentage(["present", "late", "absent", "excused"])).toBe(67));
  it("does not fabricate a percentage without eligible lectures", () =>
    expect(attendancePercentage(["excused"])).toBeNull());
  it("applies the exact lateness boundary", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    expect(classifyAttendance(start, new Date("2026-01-01T00:10:00Z"), 10)).toBe("present");
    expect(classifyAttendance(start, new Date("2026-01-01T00:10:00.001Z"), 10)).toBe("late");
  });
});
describe("validation", () => {
  it("rejects incomplete registrations", () =>
    expect(registerSchema.safeParse({ email: "a@example.com", password: "secret" }).success).toBe(
      false,
    ));
  it("rejects mismatched passwords", () =>
    expect(
      registerSchema.safeParse({
        full_name: "Test Student",
        university_id: "S1",
        email: "s@example.com",
        password: "long-password-12",
        confirm_password: "different",
        department_id: crypto.randomUUID(),
        academic_level_id: crypto.randomUUID(),
      }).success,
    ).toBe(false));
  it("rejects late thresholds beyond duration", () =>
    expect(
      lectureSchema.safeParse({
        course_id: crypto.randomUUID(),
        title: "Lecture",
        scheduled_at: "2026-01-01T00:00:00Z",
        duration_minutes: 5,
        late_after_minutes: 10,
      }).success,
    ).toBe(false));
});
describe("signed QR tokens", () => {
  process.env.QR_SIGNING_SECRET = "test-only-secret-with-at-least-32-characters";
  it("binds a unique token to the exact session and version", async () => {
    const id = crypto.randomUUID();
    const a = await issueToken(id, 2),
      b = await issueToken(id, 2);
    expect(a).not.toBe(b);
    expect(await verifyToken(a)).toMatchObject({ sessionId: id, version: 2 });
  });
  it("rejects expired tokens", async () => {
    await expect(verifyToken(await issueToken(crypto.randomUUID(), 1, -1))).rejects.toThrow(
      "INVALID_QR",
    );
  });
  it("rejects tampering", async () => {
    const token = await issueToken(crypto.randomUUID(), 1);
    const [h, p, s] = token.split(".");
    await expect(
      verifyToken(`${h}.${p}.${s[0] === "a" ? "b" : "a"}${s.slice(1)}`),
    ).rejects.toThrow();
  });
});
describe("confirm tickets", () => {
  process.env.QR_SIGNING_SECRET = "test-only-secret-with-at-least-32-characters";
  const student = crypto.randomUUID();
  const qrAt = (secondsAgo: number) => ({ sessionId: crypto.randomUUID(), version: 3, expiresAt: new Date(Date.now() - secondsAgo * 1000).toISOString() });
  it("keeps Confirm working for a minute after the code expired", () => {
    const qr = qrAt(30);
    expect(verifyConfirmTicket(issueConfirmTicket(student, qr), student)).toMatchObject({ sessionId: qr.sessionId, version: 3 });
  });
  it("stops after the grace minute", () => {
    expect(() => verifyConfirmTicket(issueConfirmTicket(student, qrAt(CONFIRM_GRACE + 5)), student)).toThrow("INVALID_QR");
  });
  it("is useless to anyone else", () => {
    expect(() => verifyConfirmTicket(issueConfirmTicket(student, qrAt(0)), crypto.randomUUID())).toThrow("INVALID_QR");
  });
  it("can't be swapped with a QR code or tampered with", async () => {
    const token = await issueToken(crypto.randomUUID(), 1);
    expect(() => verifyConfirmTicket(token, student)).toThrow("INVALID_QR");
    const ticket = issueConfirmTicket(student, qrAt(0));
    await expect(verifyToken(ticket)).rejects.toThrow("INVALID_QR");
    const [h, p, sig] = ticket.split(".");
    expect(() => verifyConfirmTicket(`${h}.${p}.${sig[0] === "a" ? "b" : "a"}${sig.slice(1)}`, student)).toThrow("INVALID_QR");
  });
});
describe("translation completeness", () => {
  it("has matching Arabic and English keys", () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(ar.errors).sort()).toEqual(Object.keys(en.errors).sort());
  });
  it("provides the required duplicate attendance message", () =>
    expect(ar.errors.ALREADY_RECORDED).toBe("تم تسجيل حضورك بالفعل في هذه المحاضرة."));
});
