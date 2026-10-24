import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { en, ar } from "@/i18n/messages";
import { formatDateTime } from "@/lib/format";
import { renderNotification, type NotificationKind } from "./render";

const MAX_ATTEMPTS = 5;
const BATCH = 50;

/** Transactional email for notifications. Requires RESEND_API_KEY and NOTIFICATIONS_FROM (server-only). */
export function emailConfigured() {
  return !!process.env.RESEND_API_KEY && !!process.env.NOTIFICATIONS_FROM;
}

function translator(locale: string) {
  const messages = (locale === "ar" ? ar : en) as unknown as Record<string, string>;
  return (key: string, vars: Record<string, string> = {}) =>
    String(messages[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}

type Delivery = {
  id: number;
  attempts: number;
  notifications: { kind: NotificationKind; params: Record<string, unknown>; link: string | null; profiles: { email: string; locale: string } | null } | null;
};

/**
 * Sends due email deliveries. Idempotent per delivery row (unique per notification), retries with
 * exponential backoff, and marks rows failed after MAX_ATTEMPTS. Never logs addresses or content.
 */
export async function processEmailDeliveries(db: SupabaseClient, timezone: string) {
  if (!emailConfigured()) {
    const { count } = await db.from("notification_deliveries").select("id", { count: "exact", head: true }).eq("status", "pending");
    return { configured: false, pending: count || 0, sent: 0, failed: 0 };
  }
  const { data, error } = await db
    .from("notification_deliveries")
    .select("id, attempts, notifications(kind, params, link, profiles(email, locale))")
    .eq("status", "pending")
    .lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at")
    .limit(BATCH);
  if (error) throw new Error("SERVER_ERROR");
  let sent = 0,
    failed = 0;
  for (const d of (data || []) as unknown as Delivery[]) {
    const n = d.notifications;
    const to = n?.profiles?.email;
    if (!n || !to) {
      await db.from("notification_deliveries").update({ status: "failed", last_error: "no recipient", updated_at: new Date().toISOString() }).eq("id", d.id);
      failed++;
      continue;
    }
    const locale = n.profiles?.locale === "ar" ? "ar" : "en";
    const t = translator(locale);
    const { title, body } = renderNotification(n, t, (iso) => formatDateTime(iso, locale, timezone, { dateStyle: "medium", timeStyle: "short" }));
    const link = n.link ? `${process.env.APP_URL || ""}${n.link}` : process.env.APP_URL || "";
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.NOTIFICATIONS_FROM,
          to,
          subject: title,
          text: `${title}\n\n${body}\n\n${link}`,
          html: emailHtml(title, body, link, locale, t("openInApp")),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`provider ${res.status}`);
      await db.from("notification_deliveries").update({ status: "sent", attempts: d.attempts + 1, last_error: null, updated_at: new Date().toISOString() }).eq("id", d.id);
      sent++;
    } catch (e) {
      const attempts = d.attempts + 1;
      const done = attempts >= MAX_ATTEMPTS;
      await db
        .from("notification_deliveries")
        .update({
          status: done ? "failed" : "pending",
          attempts,
          last_error: (e instanceof Error ? e.message : "error").slice(0, 200),
          next_attempt_at: new Date(Date.now() + 2 ** attempts * 60_000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", d.id);
      if (done) failed++;
    }
  }
  return { configured: true, pending: 0, sent, failed };
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function emailHtml(title: string, body: string, link: string, locale: string, cta: string) {
  const dir = locale === "ar" ? "rtl" : "ltr";
  return `<!doctype html><html lang="${locale}" dir="${dir}"><body style="margin:0;background:#f4f6fb;font-family:Segoe UI,Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border:1px solid #e5e9f2;border-radius:14px;">
<tr><td style="padding:24px 28px;color:#0f1f3d;text-align:${dir === "rtl" ? "right" : "left"};">
<p style="margin:0 0 16px;font-weight:700;font-size:16px;">AttendX</p>
<h1 style="margin:0 0 10px;font-size:20px;line-height:1.35;">${escape(title)}</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">${escape(body)}</p>
${link ? `<a href="${escape(link)}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;">${escape(cta)}</a>` : ""}
</td></tr></table></td></tr></table></body></html>`;
}
