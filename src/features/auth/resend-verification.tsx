"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { MailPlus } from "lucide-react";
import { post } from "@/lib/http-client";
import { Button } from "@/components/ui/button";

/** Supabase allows one email per user per 60s; the shared hourly quota needs a longer pause. */
const COOLDOWN = 60;
const QUOTA_COOLDOWN = 300;
const MAX_RESENDS = 3;

/**
 * Resend the account-verification email, with a visible cooldown and a small cap so students
 * can't hammer the (Gmail) SMTP quota. Answers never reveal whether an account exists.
 */
export function ResendVerification({ email, startCooldown = 0 }: { email: string; startCooldown?: number }) {
  const t = useTranslations();
  const [wait, setWait] = useState(startCooldown);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const capped = sent >= MAX_RESENDS;

  async function resend() {
    setBusy(true);
    setMessage(null);
    try {
      await post("/api/auth/resend-verification", { email: email.trim() });
      setSent((n) => n + 1);
      setWait(COOLDOWN);
      setMessage({ tone: "ok", text: t("verificationResent") });
    } catch (e) {
      const code = e instanceof Error ? e.message : "SERVER_ERROR";
      setWait(code === "EMAIL_RATE_LIMIT" ? QUOTA_COOLDOWN : COOLDOWN);
      setMessage({
        tone: "error",
        text: t(`errors.${["EMAIL_RATE_LIMIT", "RATE_LIMIT", "NETWORK_ERROR"].includes(code) ? code : "EMAIL_SEND_FAILED"}`),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-xs" aria-live="polite">
      <Button
        type="button"
        variant="outline"
        loading={busy}
        disabled={!valid || wait > 0 || capped}
        onClick={resend}
      >
        <MailPlus size={16} aria-hidden />
        {wait > 0 ? t("resendIn", { seconds: String(wait) }) : t("resendVerification")}
      </Button>
      {!valid && <span className="field-hint">{t("enterEmailToResend")}</span>}
      {message && (
        <span className={`text-sm ${message.tone === "ok" ? "text-success" : "text-danger"}`} role={message.tone === "error" ? "alert" : undefined}>
          {message.text}
        </span>
      )}
      {capped && <span className="field-hint">{t("resendLimitReached")}</span>}
    </div>
  );
}
