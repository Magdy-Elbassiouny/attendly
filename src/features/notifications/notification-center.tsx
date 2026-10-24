"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Bell, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { formatDateTime } from "@/lib/format";
import { renderNotification, type NotificationRow } from "@/lib/notifications/render";
import { Card, EmptyState } from "@/components/ui/primitives";
import { Switch } from "@/components/ui/controls";
import { Button } from "@/components/ui/button";
import { KIND_ICON, relativeTime } from "./notification-bell";

export interface Preferences {
  lecture_reminders: boolean;
  lecture_changes: boolean;
  attendance_updates: boolean;
  email: boolean;
}

/** Full notification history with read state, plus the user's notification preferences. */
export function NotificationCenter({
  items,
  preferences,
  emailAvailable,
  timezone,
}: {
  items: NotificationRow[];
  preferences: Preferences;
  emailAvailable: boolean;
  timezone: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [list, setList] = useState(items);
  const [prefs, setPrefs] = useState(preferences);
  const [saving, setSaving] = useState(false);
  const unread = list.filter((n) => !n.read_at).length;
  const fmt = (iso: string) => formatDateTime(iso, locale, timezone, { dateStyle: "medium", timeStyle: "short" });

  async function readAll() {
    setList((l) => l.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() })));
    await post("/api/notifications", { action: "read_all" }).catch(() => toast.error(t("errors.SERVER_ERROR")));
    router.refresh();
  }
  async function markRead(n: NotificationRow) {
    if (n.read_at) return;
    setList((l) => l.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
    await post("/api/notifications", { action: "read", ids: [n.id] }).catch(() => {});
  }
  async function savePrefs(next: Preferences) {
    setPrefs(next);
    setSaving(true);
    try {
      await post("/api/notifications", { action: "preferences", ...next });
      toast.success(t("saved"));
    } catch {
      setPrefs(prefs);
      toast.error(t("errors.SERVER_ERROR"));
    } finally {
      setSaving(false);
    }
  }

  const toggles: { key: keyof Preferences; label: string; hint: string }[] = [
    { key: "lecture_reminders", label: t("prefReminders"), hint: t("prefRemindersHint") },
    { key: "lecture_changes", label: t("prefChanges"), hint: t("prefChangesHint") },
    { key: "attendance_updates", label: t("prefAttendance"), hint: t("prefAttendanceHint") },
  ];

  return (
    <div className="grid notif-center">
      <Card
        flush
        title={t("notifications")}
        description={unread ? t("notificationsUnread", { count: String(unread) }) : t("allCaughtUp")}
        action={
          unread > 0 && (
            <Button variant="outline" size="sm" onClick={readAll}>
              <CheckCheck size={14} aria-hidden />
              {t("markAllRead")}
            </Button>
          )
        }
      >
        {list.length === 0 ? (
          <EmptyState icon={Bell} title={t("noNotifications")} description={t("noNotificationsHint")} />
        ) : (
          <ul className="notif-list notif-list-page">
            {list.map((n) => {
              const Icon = KIND_ICON[n.kind] || Bell;
              const { title, body } = renderNotification(n, t, fmt);
              const content = (
                <>
                  <span className={`notif-icon kind-${n.kind}`} aria-hidden>
                    <Icon size={16} />
                  </span>
                  <span className="notif-text">
                    <strong>{title}</strong>
                    {body && <span>{body}</span>}
                    <time dateTime={n.created_at} title={fmt(n.created_at)}>
                      {relativeTime(n.created_at, locale)}
                    </time>
                  </span>
                  {!n.read_at && <span className="notif-dot" aria-label={t("unread")} />}
                </>
              );
              return (
                <li key={n.id}>
                  {n.link ? (
                    <Link className={`notif-item ${n.read_at ? "" : "is-unread"}`} href={n.link} onClick={() => void markRead(n)}>
                      {content}
                    </Link>
                  ) : (
                    <button type="button" className={`notif-item ${n.read_at ? "" : "is-unread"}`} onClick={() => void markRead(n)}>
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card title={t("notificationPreferences")} description={t("notificationPreferencesHint")}>
        <div className="stack-sm">
          {toggles.map((x) => (
            <div key={x.key} className="pref-row">
              <span className="stack-xs" style={{ minWidth: 0 }}>
                <strong className="text-sm">{x.label}</strong>
                <span className="text-xs muted">{x.hint}</span>
              </span>
              <Switch checked={prefs[x.key]} disabled={saving} showLabel={false} label={x.label} onChange={(v) => savePrefs({ ...prefs, [x.key]: v })} />
            </div>
          ))}
          <div className="pref-row">
            <span className="stack-xs" style={{ minWidth: 0 }}>
              <strong className="text-sm">{t("prefEmail")}</strong>
              <span className="text-xs muted">{emailAvailable ? t("prefEmailHint") : t("prefEmailUnavailable")}</span>
            </span>
            <Switch
              checked={emailAvailable && prefs.email}
              disabled={saving || !emailAvailable}
              showLabel={false}
              label={t("prefEmail")}
              onChange={(v) => savePrefs({ ...prefs, email: v })}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
