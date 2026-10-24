"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Bell, CalendarClock, CalendarX2, CheckCheck, CircleCheck, QrCode, Smartphone, TriangleAlert, type LucideIcon } from "lucide-react";
import { get, post } from "@/lib/http-client";
import { browserClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/format";
import { renderNotification, type NotificationKind, type NotificationRow } from "@/lib/notifications/render";
import { Menu } from "@/components/ui/menu";

export const KIND_ICON: Record<NotificationKind, LucideIcon> = {
  lecture_reminder: CalendarClock,
  lecture_rescheduled: CalendarClock,
  lecture_cancelled: CalendarX2,
  attendance_opened: QrCode,
  attendance_recorded: CircleCheck,
  attendance_low: TriangleAlert,
  attendance_low_course: TriangleAlert,
  device_request: Smartphone,
};

/** "5 min ago" style relative time in the reader's language. */
export function relativeTime(iso: string, locale: string) {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(`${locale}-u-nu-latn`, { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  return rtf.format(Math.round(diff / 86400), "day");
}

/**
 * Header bell: unread count, the latest notifications, mark as read. Updates live through Supabase
 * Realtime (own rows only, enforced by RLS) with a 60-second poll as a fallback. Hidden when
 * notifications aren't available (e.g. the local demo).
 */
export function NotificationBell({ userId, allHref }: { userId: string; allHref?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unread, setUnread] = useState(0);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await get<{ items: NotificationRow[]; unread: number }>("/api/notifications?limit=12");
      setItems(data.items);
      setUnread(data.unread);
      setReady(true);
    } catch {
      // Not available here (signed out, demo); keep the bell hidden.
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 60_000);
    let channel: ReturnType<ReturnType<typeof browserClient>["channel"]> | null = null;
    let db: ReturnType<typeof browserClient> | null = null;
    try {
      db = browserClient();
      channel = db
        .channel(`notifications-${userId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => void load())
        .subscribe();
    } catch {
      // Realtime unavailable; polling still works.
    }
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      if (db && channel) void db.removeChannel(channel);
    };
  }, [load, userId]);

  if (!ready) return null;

  const fmt = (iso: string) => formatDateTime(iso, locale, Intl.DateTimeFormat().resolvedOptions().timeZone, { dateStyle: "medium", timeStyle: "short" });

  async function open(n: NotificationRow, close: () => void) {
    close();
    if (!n.read_at) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
      void post("/api/notifications", { action: "read", ids: [n.id] }).catch(() => {});
    }
    if (n.link) router.push(n.link);
  }

  async function readAll() {
    setItems((list) => list.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() })));
    setUnread(0);
    await post("/api/notifications", { action: "read_all" }).catch(() => load());
  }

  return (
    <Menu
      label={unread ? t("notificationsUnread", { count: String(unread) }) : t("notifications")}
      triggerClassName="btn btn-ghost btn-icon notif-trigger"
      className="notif-menu"
      trigger={
        <>
          <Bell size={18} aria-hidden />
          {unread > 0 && (
            <span className="notif-count num" aria-hidden>
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </>
      }
    >
      {(close) => (
        <div className="notif-panel">
          <div className="notif-panel-head">
            <strong>{t("notifications")}</strong>
            {unread > 0 && (
              <button type="button" role="menuitem" className="btn btn-ghost btn-sm" onClick={readAll}>
                <CheckCheck size={14} aria-hidden />
                {t("markAllRead")}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="notif-empty">{t("noNotifications")}</p>
          ) : (
            <ul className="notif-list">
              {items.map((n) => {
                const Icon = KIND_ICON[n.kind] || Bell;
                const { title, body } = renderNotification(n, t, fmt);
                return (
                  <li key={n.id}>
                    <button type="button" role="menuitem" className={`notif-item ${n.read_at ? "" : "is-unread"}`} onClick={() => open(n, close)}>
                      <span className={`notif-icon kind-${n.kind}`} aria-hidden>
                        <Icon size={16} />
                      </span>
                      <span className="notif-text">
                        <strong>{title}</strong>
                        {body && <span>{body}</span>}
                        <time dateTime={n.created_at}>{relativeTime(n.created_at, locale)}</time>
                      </span>
                      {!n.read_at && <span className="notif-dot" aria-label={t("unread")} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {allHref && (
            <Link role="menuitem" className="notif-all" href={allHref} onClick={close}>
              {t("allNotifications")}
            </Link>
          )}
        </div>
      )}
    </Menu>
  );
}
