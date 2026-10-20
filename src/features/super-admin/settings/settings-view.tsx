"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Save, ShieldCheck } from "lucide-react";
import { post } from "@/lib/http-client";
import { toast } from "sonner";
import type { SystemSettings } from "@/types/domain";
import { PageHeader } from "@/components/ui/primitives";
import { FormField } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { Preferences } from "@/components/preferences";

const TIMEZONES = ["Africa/Cairo", "Asia/Riyadh", "Asia/Dubai", "UTC", "Europe/London", "America/New_York"];

export function SettingsView({ initialSettings }: { initialSettings: SystemSettings }) {
  const t = useTranslations();
  const [settings, setSettings] = useState<SystemSettings>(initialSettings);
  const [submitting, setSubmitting] = useState(false);

  const [universityName, setUniversityName] = useState(settings.university_name);
  const [brandName, setBrandName] = useState(settings.brand_name || "Attendly");
  const [timezone, setTimezone] = useState(settings.timezone || "Africa/Cairo");
  const [qrTtl, setQrTtl] = useState(settings.qr_ttl_seconds || 30);
  const [defaultDuration, setDefaultDuration] = useState(settings.default_session_duration_minutes || 60);
  const [lateThreshold, setLateThreshold] = useState(settings.default_late_threshold_minutes || 10);
  const [lowAttendanceThreshold, setLowAttendanceThreshold] = useState(settings.low_attendance_threshold || 75);
  const [allowedDomains, setAllowedDomains] = useState((settings.allowed_email_domains || []).join(", "));
  const [registrationEnabled, setRegistrationEnabled] = useState(settings.registration_enabled ?? true);
  const [courseAttendanceDefault, setCourseAttendanceDefault] = useState(settings.course_attendance_default ?? true);

  const dirty =
    universityName !== settings.university_name ||
    brandName !== (settings.brand_name || "Attendly") ||
    timezone !== (settings.timezone || "Africa/Cairo") ||
    Number(qrTtl) !== (settings.qr_ttl_seconds || 30) ||
    Number(defaultDuration) !== (settings.default_session_duration_minutes || 60) ||
    Number(lateThreshold) !== (settings.default_late_threshold_minutes || 10) ||
    Number(lowAttendanceThreshold) !== (settings.low_attendance_threshold || 75) ||
    allowedDomains !== (settings.allowed_email_domains || []).join(", ") ||
    registrationEnabled !== (settings.registration_enabled ?? true) ||
    courseAttendanceDefault !== (settings.course_attendance_default ?? true);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        university_name: universityName,
        brand_name: brandName,
        timezone: timezone,
        qr_ttl_seconds: Number(qrTtl),
        default_session_duration_minutes: Number(defaultDuration),
        default_late_threshold_minutes: Number(lateThreshold),
        low_attendance_threshold: Number(lowAttendanceThreshold),
        allowed_email_domains: allowedDomains,
        registration_enabled: registrationEnabled,
        course_attendance_default: courseAttendanceDefault,
      };
      await post("/api/super-admin/settings", payload);
      const domains = allowedDomains.split(",").map((s) => s.trim()).filter(Boolean);
      setSettings((prev) => ({ ...prev, ...payload, allowed_email_domains: domains }));
      setAllowedDomains(domains.join(", "));
      toast.success(t("saved"));
    } catch {
      toast.error(t("errors.INVALID_INPUT"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="stack">
      <PageHeader eyebrow={t("navSystem")} title={t("systemSettings")} description={t("settingsDescription")} />

      <form onSubmit={handleSubmit} className="card card-flush">
        <section className="settings-section">
          <div>
            <h2>{t("settingsAttendanceTitle")}</h2>
            <p>{t("settingsAttendanceHint")}</p>
          </div>
          <div className="form-grid">
            <FormField label={t("defaultQrRotation")} htmlFor="set-ttl" hint={t("qrTtlHint")}>
              <input id="set-ttl" className="input" type="number" min={15} max={120} required value={qrTtl} onChange={(e) => setQrTtl(Number(e.target.value))} />
            </FormField>
            <FormField label={t("defaultDuration")} htmlFor="set-dur" hint={t("defaultDurationHint")}>
              <input id="set-dur" className="input" type="number" min={15} max={300} required value={defaultDuration} onChange={(e) => setDefaultDuration(Number(e.target.value))} />
            </FormField>
            <FormField label={t("defaultLateThreshold")} htmlFor="set-late" hint={t("lateThresholdHint")}>
              <input id="set-late" className="input" type="number" min={1} max={60} required value={lateThreshold} onChange={(e) => setLateThreshold(Number(e.target.value))} />
            </FormField>
            <FormField label={t("lowAttendanceThreshold")} htmlFor="set-low" hint={t("lowThresholdHint")}>
              <input id="set-low" className="input" type="number" min={1} max={100} required value={lowAttendanceThreshold} onChange={(e) => setLowAttendanceThreshold(Number(e.target.value))} />
            </FormField>
          </div>
        </section>

        <section className="settings-section">
          <div>
            <h2>{t("settingsAccessTitle")}</h2>
            <p>{t("settingsAccessHint")}</p>
          </div>
          <div className="stack-sm">
            <FormField label={t("allowed_email_domains")} htmlFor="set-domains" hint={t("domainsHint")}>
              <input id="set-domains" className="input" required dir="ltr" value={allowedDomains} onChange={(e) => setAllowedDomains(e.target.value)} placeholder="university.edu, campus.edu.eg" />
            </FormField>
            <label className="checkbox-row">
              <input type="checkbox" checked={registrationEnabled} onChange={(e) => setRegistrationEnabled(e.target.checked)} />
              <span>
                <strong>{t("registrationEnabled")}</strong>
                <span>{t("registrationEnabledHint")}</span>
              </span>
            </label>
            <label className="checkbox-row">
              <input type="checkbox" checked={courseAttendanceDefault} onChange={(e) => setCourseAttendanceDefault(e.target.checked)} />
              <span>
                <strong>{t("courseAttendanceDefault")}</strong>
                <span>{t("courseAttendanceDefaultHint")}</span>
              </span>
            </label>
          </div>
        </section>

        <section className="settings-section">
          <div>
            <h2>{t("settingsBrandingTitle")}</h2>
            <p>{t("settingsBrandingHint")}</p>
          </div>
          <div className="form-grid">
            <FormField label={t("universityName")} htmlFor="set-uni">
              <input id="set-uni" className="input" required value={universityName} onChange={(e) => setUniversityName(e.target.value)} />
            </FormField>
            <FormField label={t("brandName")} htmlFor="set-brand">
              <input id="set-brand" className="input" required value={brandName} onChange={(e) => setBrandName(e.target.value)} />
            </FormField>
            <FormField label={t("timezone")} htmlFor="set-tz" className="wide" hint={t("timezoneHint")}>
              <select id="set-tz" className="select" required value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {[...new Set([timezone, ...TIMEZONES])].map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
        </section>

        <section className="settings-section">
          <div>
            <h2>{t("settingsPersonalTitle")}</h2>
            <p>{t("settingsPersonalHint")}</p>
          </div>
          <div>
            <Preferences />
          </div>
        </section>

        <div className="sticky-actions">
          <span className="row text-xs muted" style={{ gap: 6 }}>
            <ShieldCheck size={14} aria-hidden />
            {t("settingsAuditNote")}
          </span>
          <Button type="submit" loading={submitting} disabled={!dirty}>
            <Save size={15} aria-hidden />
            {t("saveSettings")}
          </Button>
        </div>
      </form>
    </div>
  );
}
