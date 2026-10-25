"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Check, Copy, KeyRound, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { FormField } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { randomPassword } from "@/features/super-admin/doctors/doctors-management";

const empty = { full_name: "", email: "", university_id: "", phone: "", department_id: "", academic_level_id: "" };
const KNOWN = ["EMAIL_DOMAIN_NOT_ALLOWED", "EMAIL_EXISTS", "UNIVERSITY_ID_TAKEN", "INVALID_INPUT", "RATE_LIMIT", "FORBIDDEN", "NETWORK_ERROR"];

/**
 * Super admin creates a student account with a generated password, then copies the sign-in
 * details to send to the student. The account is confirmed, so no verification email is needed.
 */
export function AddStudent({
  departments,
  levels,
}: {
  departments: { id: string; name: string }[];
  levels: { id: string; name: string }[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((v) => ({ ...v, [k]: e.target.value }));

  function start() {
    setForm(empty);
    setPassword(randomPassword());
    setError("");
    setCreated(null);
    setCopied(false);
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const email = form.email.trim().toLowerCase();
      await post("/api/super-admin/users", {
        action: "create_doctor",
        role: "student",
        full_name: form.full_name,
        email,
        phone: form.phone,
        university_id: form.university_id.trim() || undefined,
        department_id: form.department_id || null,
        academic_level_id: form.academic_level_id || null,
        password,
      });
      setCreated({ email, password });
      router.refresh();
    } catch (err) {
      const code = err instanceof Error ? err.message : "SERVER_ERROR";
      setError(KNOWN.includes(code) ? `errors.${code}` : "errors.SERVER_ERROR");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(`${t("email")}: ${created.email}\n${t("password")}: ${created.password}`);
      setCopied(true);
      toast.success(t("credentialsCopied"));
    } catch {
      toast.error(t("errors.SERVER_ERROR"));
    }
  }

  return (
    <>
      <Button size="sm" onClick={start}>
        <UserPlus size={14} aria-hidden />
        {t("addStudent")}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={created ? t("studentCreatedTitle") : t("addStudent")}
        description={created ? t("studentCreatedHint") : t("addStudentHint")}
        icon={UserPlus}
        busy={busy}
        size="lg"
        footer={
          created ? (
            <>
              <Button variant="outline" onClick={start}>
                {t("addAnotherStudent")}
              </Button>
              <Button onClick={() => setOpen(false)}>{t("done")}</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                {t("cancelAction")}
              </Button>
              <Button type="submit" form="create-student" loading={busy}>
                <UserPlus size={15} aria-hidden />
                {t("createStudent")}
              </Button>
            </>
          )
        }
      >
        {created ? (
          <div className="stack-sm">
            <dl className="kv credentials" dir="ltr">
              <div>
                <dt>{t("email")}</dt>
                <dd>{created.email}</dd>
              </div>
              <div>
                <dt>{t("password")}</dt>
                <dd className="num">{created.password}</dd>
              </div>
            </dl>
            <Button variant="outline" onClick={copy}>
              {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
              {t("copyCredentials")}
            </Button>
            <p className="text-xs muted">{t("studentCredentialsNote")}</p>
          </div>
        ) : (
          <form id="create-student" onSubmit={submit} className="stack-sm">
            {error && (
              <div className="alert alert-danger" role="alert">
                {t(error)}
              </div>
            )}
            <div className="form-grid">
              <FormField label={t("full_name")} htmlFor="new-stu-name">
                <input id="new-stu-name" className="input" required minLength={2} maxLength={120} autoComplete="off" value={form.full_name} onChange={set("full_name")} />
              </FormField>
              <FormField label={t("email")} htmlFor="new-stu-email" hint={t("doctorEmailHint")}>
                <input id="new-stu-email" className="input" type="email" required dir="ltr" autoComplete="off" value={form.email} onChange={set("email")} />
              </FormField>
              <FormField label={t("university_id")} htmlFor="new-stu-uid" optional>
                <input id="new-stu-uid" className="input" minLength={2} maxLength={40} dir="ltr" autoComplete="off" value={form.university_id} onChange={set("university_id")} />
              </FormField>
              <FormField label={t("phone")} htmlFor="new-stu-phone">
                <input
                  id="new-stu-phone"
                  className="input"
                  type="tel"
                  inputMode="tel"
                  required
                  pattern="\+?[0-9\s\-]{8,20}"
                  title={t("errors.invalidPhone")}
                  placeholder={t("phonePlaceholder")}
                  dir="ltr"
                  autoComplete="off"
                  value={form.phone}
                  onChange={set("phone")}
                />
              </FormField>
              <FormField label={t("department_id")} htmlFor="new-stu-dept" optional>
                <select id="new-stu-dept" className="select" value={form.department_id} onChange={set("department_id")}>
                  <option value="">{t("noDepartment")}</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label={t("academic_level_id")} htmlFor="new-stu-level" optional>
                <select id="new-stu-level" className="select" value={form.academic_level_id} onChange={set("academic_level_id")}>
                  <option value="">—</option>
                  {levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label={t("password")} htmlFor="new-stu-pass" className="wide" hint={t("generatedPasswordHint")}>
                <div className="row row-nowrap" style={{ gap: 8 }}>
                  <input id="new-stu-pass" className="input grow" readOnly dir="ltr" value={password} />
                  <Button type="button" variant="outline" onClick={() => setPassword(randomPassword())}>
                    <KeyRound size={15} aria-hidden />
                    {t("generatePassword")}
                  </Button>
                </div>
              </FormField>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}
