/**
 * Supabase Auth email errors -> app codes. Rate limits (Supabase's per-hour email quota, which
 * custom SMTP such as Gmail needs kept low) and SMTP delivery failures get their own messages.
 */
export function emailError(error: { code?: string; status?: number; message?: string }) {
  if (error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit" || error.status === 429)
    return "EMAIL_RATE_LIMIT";
  if (/sending|smtp|deliver/i.test(error.message || "")) return "EMAIL_SEND_FAILED";
  return null;
}
