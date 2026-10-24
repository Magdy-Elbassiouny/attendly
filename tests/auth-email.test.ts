import { describe, it, expect } from "vitest";
import { emailError } from "@/lib/auth/email-errors";
import { apiError } from "@/lib/security/http";

describe("auth email errors", () => {
  it("maps Supabase's email quota to EMAIL_RATE_LIMIT", () => {
    expect(emailError({ code: "over_email_send_rate_limit", status: 429 })).toBe("EMAIL_RATE_LIMIT");
    expect(emailError({ status: 429, message: "Too many requests" })).toBe("EMAIL_RATE_LIMIT");
  });
  it("maps SMTP failures to EMAIL_SEND_FAILED", () => {
    expect(emailError({ status: 500, message: "Error sending confirmation email" })).toBe("EMAIL_SEND_FAILED");
    expect(emailError({ status: 500, message: "Error sending recovery email" })).toBe("EMAIL_SEND_FAILED");
  });
  it("leaves unrelated errors alone", () => {
    expect(emailError({ code: "weak_password", status: 422, message: "Password is too weak" })).toBeNull();
  });
  it("reports EMAIL_RATE_LIMIT exactly (not the shorter RATE_LIMIT) with HTTP 429", async () => {
    const res = apiError(new Error("EMAIL_RATE_LIMIT"));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "EMAIL_RATE_LIMIT" });
  });
  it("reports an unconfirmed email as its own code", async () => {
    expect(await apiError(new Error("EMAIL_NOT_CONFIRMED")).json()).toEqual({ error: "EMAIL_NOT_CONFIRMED" });
  });
});
