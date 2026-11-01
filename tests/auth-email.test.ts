import { describe, it, expect } from "vitest";
import { emailError, signInError } from "@/lib/auth/email-errors";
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
  it("doesn't report Supabase's sign-in limit as a wrong password", () => {
    expect(signInError({ code: "over_request_rate_limit", status: 429 })).toBe("RATE_LIMIT");
    expect(signInError({ code: "invalid_credentials", status: 400 })).toBe("UNAUTHENTICATED");
    expect(signInError({ code: "email_not_confirmed", status: 400 })).toBe("EMAIL_NOT_CONFIRMED");
  });
  it("tells a student whose account was created that only the sign-in is pending", async () => {
    expect(await apiError(new Error("ACCOUNT_CREATED_SIGN_IN")).json()).toEqual({ error: "ACCOUNT_CREATED_SIGN_IN" });
  });
  it("reports an unconfirmed email as its own code", async () => {
    expect(await apiError(new Error("EMAIL_NOT_CONFIRMED")).json()).toEqual({ error: "EMAIL_NOT_CONFIRMED" });
  });
});
