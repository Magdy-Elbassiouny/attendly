"use client";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Eye,
  EyeOff,
  MailCheck,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  FlaskConical,
  GraduationCap,
  Stethoscope,
} from "lucide-react";
import { post } from "@/lib/http-client";
import { registerSchema, loginSchema } from "@/lib/validation/schemas";
import { Brand } from "@/components/brand";
import { Preferences } from "@/components/preferences";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/primitives";
import { ResendVerification } from "./resend-verification";
type Option = { id: string; name: string };
type Values = Record<string, string>;

function strength(pw: string) {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 12) score++;
  if (pw.length >= 16) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  return pw.length < 12 ? 1 : Math.max(2, Math.min(4, score));
}

function PasswordInput({
  id,
  autoComplete,
  invalid,
  describedBy,
  registration,
}: {
  id: string;
  autoComplete: string;
  invalid: boolean;
  describedBy?: string;
  registration: ReturnType<ReturnType<typeof useForm<Values>>["register"]>;
}) {
  const t = useTranslations();
  const [visible, setVisible] = useState(false);
  return (
    <div className="input-wrap">
      <input
        id={id}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        dir="ltr"
        {...registration}
      />
      <button
        type="button"
        className="input-action"
        onClick={() => setVisible((v) => !v)}
        aria-label={t(visible ? "hidePassword" : "showPassword")}
        aria-pressed={visible}
      >
        {visible ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
      </button>
    </div>
  );
}

export function AuthForm({
  mode,
  departments = [],
  levels = [],
  next = "",
  initialError = "",
  quickAccounts = [],
}: {
  mode: string;
  departments?: Option[];
  levels?: Option[];
  next?: string;
  initialError?: string;
  quickAccounts?: { email: string; password: string; role: string; name: string }[];
}) {
  const t = useTranslations(),
    uid = useId(),
    [error, setError] = useState(initialError),
    [done, setDone] = useState(false),
    [sentTo, setSentTo] = useState("");
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>();
  const isRegister = mode === "register",
    isLogin = mode === "login",
    newPassword = mode === "register" || mode === "reset-password";
  const password = watch("password") || "";
  const level = strength(password);

  async function submit(values: Values) {
    setError("");
    if (
      (isRegister && !registerSchema.safeParse(values).success) ||
      (isLogin && !loginSchema.safeParse(values).success)
    ) {
      setError(isRegister && values.password !== values.confirm_password ? "PASSWORD_MISMATCH" : "INVALID_INPUT");
      return;
    }
    try {
      const data = await post<{ redirect?: string }>(`/api/auth/${mode}`, { ...values, next });
      if (data.redirect) window.location.assign(data.redirect);
      else {
        setSentTo(String(values.email || "").trim());
        setDone(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "SERVER_ERROR");
    }
  }

  const fid = (f: string) => `${uid}-${f}`;
  const fieldError = (f: string) => {
    const e = errors[f];
    if (!e) return null;
    const key =
      f === "confirm_password" && e.type === "validate"
        ? "errors.PASSWORD_MISMATCH"
        : f.includes("password") && newPassword
          ? "errors.passwordHint"
          : e.type === "required"
            ? "errors.required"
            : f === "email"
              ? "errors.invalidEmail"
              : f === "phone"
                ? "errors.invalidPhone"
                : "errors.validation";
    return (
      <small id={`${fid(f)}-error`}>
        <AlertCircle size={12} aria-hidden />
        {t(key)}
      </small>
    );
  };
  const optionalFields = ["university_id"];
  const text = (f: string, type = "text", autoComplete = "off", extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className={`field ${(f === "email" || f === "phone") && isRegister ? "wide" : ""}`} htmlFor={fid(f)}>
      <span>
        {t(f)}
        {optionalFields.includes(f) && <span className="optional"> · {t("optional")}</span>}
      </span>
      <input
        id={fid(f)}
        type={type}
        autoComplete={autoComplete}
        aria-invalid={errors[f] ? true : undefined}
        aria-describedby={errors[f] ? `${fid(f)}-error` : undefined}
        {...extra}
        {...register(f, {
          required: !optionalFields.includes(f),
          minLength: f === "full_name" || f === "university_id" ? 2 : 1,
          pattern:
            f === "email"
              ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/
              : f === "phone"
                ? /^\+?[0-9\s-]{8,20}$/
                : undefined,
        })}
      />
      {fieldError(f)}
    </label>
  );
  const select = (f: string, items: Option[]) => (
    <label className="field" htmlFor={fid(f)}>
      {t(f)}
      <select id={fid(f)} aria-invalid={errors[f] ? true : undefined} {...register(f, { required: true })}>
        <option value="">{t("selectOption")}</option>
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      {fieldError(f)}
    </label>
  );
  const passwordField = (f: "password" | "confirm_password") => (
    <div className={`field ${isRegister ? "" : "wide"}`}>
      <div className="label-row">
        <label className="field-label" htmlFor={fid(f)}>
          {t(mode === "reset-password" && f === "password" ? "newPassword" : f)}
        </label>
        {isLogin && f === "password" && (
          <Link className="auth-inline-link" href="/forgot-password">
            {t("forgotPasswordLink")}
          </Link>
        )}
      </div>
      <PasswordInput
        id={fid(f)}
        autoComplete={isLogin ? "current-password" : "new-password"}
        invalid={!!errors[f]}
        describedBy={errors[f] ? `${fid(f)}-error` : f === "password" && newPassword ? `${fid(f)}-strength` : undefined}
        registration={register(f, {
          required: true,
          minLength: newPassword ? 12 : 1,
          validate: f === "confirm_password" ? (v) => v === watch("password") : undefined,
        })}
      />
      {fieldError(f)}
      {f === "password" && newPassword && !errors[f] && (
        <div className="strength" data-level={level} id={`${fid(f)}-strength`} aria-live="polite">
          <div className="strength-bars" aria-hidden>
            <span />
            <span />
            <span />
            <span />
          </div>
          <span className="strength-label">
            {password ? t(`strength${level}`) : t("errors.passwordHint")}
          </span>
        </div>
      )}
    </div>
  );

  const headings: Record<string, { title: string; subtitle: string }> = {
    login: { title: t("loginTitle"), subtitle: t("loginSubtitle") },
    register: { title: t("registerTitle"), subtitle: t("enrollFirst") },
    "forgot-password": { title: t("forgotTitle"), subtitle: t("forgotSubtitle") },
    "reset-password": { title: t("resetTitle"), subtitle: t("resetSubtitle") },
  };
  const heading = headings[mode] ?? { title: t(mode), subtitle: "" };

  return (
    <div className="auth">
      <aside className="auth-aside" aria-hidden="false">
        <Brand name={t("brand")} subtitle={t("university")} />
        <div className="auth-copy">
          <h2>{t("authDescription")}</h2>
          <p>{t("authSubtitle")}</p>
          <ul className="auth-features">
            <li>
              <span aria-hidden>
                <QrCode size={16} />
              </span>
              <span>
                <strong>{t("featureQrTitle")}</strong>
                {t("featureQrBody")}
              </span>
            </li>
            <li>
              <span aria-hidden>
                <ShieldCheck size={16} />
              </span>
              <span>
                <strong>{t("secure")}</strong>
                {t("secureText")}
              </span>
            </li>
            <li>
              <span aria-hidden>
                <BarChart3 size={16} />
              </span>
              <span>
                <strong>{t("featureInsightsTitle")}</strong>
                {t("featureInsightsBody")}
              </span>
            </li>
          </ul>
        </div>
        <p className="auth-aside-foot">{t("authNote")}</p>
      </aside>
      <main className="auth-main">
        <div className="auth-topbar">
          <Brand name={t("brand")} />
          <Preferences />
        </div>
        <div className={`auth-panel ${isRegister ? "auth-panel-wide" : ""}`}>
          {done ? (
            <div className="stack" role="status">
              <span className="result-icon" style={{ background: "var(--success-soft)", color: "var(--success-text)" }} aria-hidden>
                {mode === "reset-password" ? <CheckCircle2 size={34} /> : <MailCheck size={34} />}
              </span>
              <header>
                <h1>{t(mode === "reset-password" ? "passwordUpdatedTitle" : "checkEmailTitle")}</h1>
                <p>{t(mode === "reset-password" ? "passwordUpdatedBody" : "checkEmail")}</p>
                {mode !== "reset-password" && sentTo && (
                  <p className="text-sm">
                    {t("sentTo")} <strong dir="ltr">{sentTo}</strong>
                  </p>
                )}
                {mode !== "reset-password" && <p className="text-sm muted">{t("checkSpamHint")}</p>}
              </header>
              {isRegister && sentTo && <ResendVerification email={sentTo} startCooldown={60} />}
              <Button asChild size="lg">
                <Link href="/login">
                  {t("backToSignIn")}
                  <ArrowRight size={16} className="flip-rtl" aria-hidden />
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <header>
                <h1>{heading.title}</h1>
                <p>{heading.subtitle}</p>
              </header>
              <form onSubmit={handleSubmit(submit)} noValidate>
                {error && (
                  <Alert tone={error === "EMAIL_NOT_CONFIRMED" ? "warning" : "danger"} icon={AlertCircle}>
                    {t(`errors.${error}`)}
                  </Alert>
                )}
                {isLogin && ["EMAIL_NOT_CONFIRMED", "LINK_EXPIRED", "LINK_INVALID"].includes(error) && (
                  <ResendVerification email={watch("email") || ""} />
                )}
                {isRegister ? (
                  <>
                    <div className="form-section-title">{t("aboutYou")}</div>
                    <div className="form-grid">
                      {text("full_name", "text", "name")}
                      {text("university_id", "text", "off", { dir: "ltr" })}
                      {text("email", "email", "email", { dir: "ltr", inputMode: "email" })}
                      {text("phone", "tel", "tel", { dir: "ltr", inputMode: "tel", placeholder: t("phonePlaceholder") })}
                      {select("department_id", departments)}
                      {select("academic_level_id", levels)}
                    </div>
                    <div className="form-section-title">{t("security")}</div>
                    <div className="form-grid">
                      {passwordField("password")}
                      {passwordField("confirm_password")}
                    </div>
                  </>
                ) : (
                  <>
                    {isLogin && quickAccounts.length > 0 && (
                      <div className="alert alert-info" role="group" aria-label={t("demoQuickAccounts")}>
                        <FlaskConical size={16} aria-hidden />
                        <div className="grow stack-sm">
                          <div>
                            <div className="alert-title">{t("demoQuickAccounts")}</div>
                            <span className="text-xs muted">{t("demoQuickAccountsHint")}</span>
                          </div>
                          <div className="row" style={{ gap: 6 }}>
                            {quickAccounts.map((a) => (
                              <Button
                                key={a.email}
                                type="button"
                                variant="outline"
                                size="sm"
                                title={a.email}
                                onClick={() => {
                                  setValue("email", a.email, { shouldValidate: true });
                                  setValue("password", a.password, { shouldValidate: true });
                                }}
                              >
                                {a.role === "student" ? <GraduationCap size={14} aria-hidden /> : <Stethoscope size={14} aria-hidden />}
                                <span dir="ltr">{a.email}</span>
                              </Button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                    {(isLogin || mode === "forgot-password") &&
                      text("email", "email", "email", { dir: "ltr", inputMode: "email", autoFocus: true })}
                    {(isLogin || mode === "reset-password") && passwordField("password")}
                  </>
                )}
                <Button type="submit" size="lg" loading={isSubmitting} className="btn-block">
                  {t(isLogin ? "login" : isRegister ? "createAccount" : mode === "forgot-password" ? "sendResetLink" : "updatePassword")}
                  {!isSubmitting && <ArrowRight size={16} className="flip-rtl" aria-hidden />}
                </Button>
              </form>
              <p className="auth-alt">
                {isLogin ? (
                  <>
                    {t("noAccount")} <Link href="/register">{t("register")}</Link>
                  </>
                ) : (
                  <>
                    {t(isRegister ? "haveAccount" : "rememberPassword")} <Link href="/login">{t("login")}</Link>
                  </>
                )}
              </p>
            </>
          )}
        </div>
        <p className="auth-foot">{t("footer")}</p>
      </main>
    </div>
  );
}
