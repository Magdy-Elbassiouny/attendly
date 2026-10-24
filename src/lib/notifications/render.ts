/**
 * Notifications are stored as a kind plus data (no text), so each reader sees them in their own
 * language. This turns one into a title and body using the app's messages.
 */
export type NotificationKind =
  | "lecture_reminder"
  | "lecture_rescheduled"
  | "lecture_cancelled"
  | "attendance_opened"
  | "attendance_recorded"
  | "attendance_low"
  | "attendance_low_course"
  | "device_request";

export interface NotificationRow {
  id: number;
  kind: NotificationKind;
  params: Record<string, unknown>;
  link: string | null;
  created_at: string;
  read_at: string | null;
}

type Translate = (key: string, vars?: Record<string, string>) => string;

export function renderNotification(n: Pick<NotificationRow, "kind" | "params">, t: Translate, formatTime: (iso: string) => string) {
  const p = n.params || {};
  const str = (k: string) => (p[k] === null || p[k] === undefined ? "" : String(p[k]));
  const vars: Record<string, string> = {
    course: str("course_code") || str("course_name"),
    title: str("title"),
    time: str("at") ? formatTime(str("at")) : "",
    closes: str("closes_at") ? formatTime(str("closes_at")) : "",
    room: str("room"),
    rate: str("rate"),
    threshold: str("threshold"),
    count: str("count"),
    status: str("status") ? t(str("status")) : "",
    label: str("label"),
  };
  const withRoom = (body: string) => (vars.room ? `${body} · ${t("room")}: ${vars.room}` : body);
  switch (n.kind) {
    case "lecture_reminder":
      return { title: t("notif_reminder_title", vars), body: withRoom(t("notif_reminder_body", vars)) };
    case "lecture_rescheduled":
      return { title: t("notif_rescheduled_title", vars), body: withRoom(t("notif_rescheduled_body", vars)) };
    case "lecture_cancelled":
      return { title: t("notif_cancelled_title", vars), body: t("notif_cancelled_body", vars) };
    case "attendance_opened":
      return { title: t("notif_opened_title", vars), body: t(vars.closes ? "notif_opened_body" : "notif_opened_body_short", vars) };
    case "attendance_recorded":
      return { title: t("notif_recorded_title", vars), body: t("notif_recorded_body", vars) };
    case "attendance_low":
      return { title: t("notif_low_title", vars), body: t("notif_low_body", vars) };
    case "attendance_low_course":
      return { title: t("notif_low_course_title", vars), body: t("notif_low_course_body", vars) };
    case "device_request":
      return { title: t("notif_device_title", vars), body: vars.label ? t("notif_device_body", vars) : "" };
    default:
      return { title: t("notifications"), body: "" };
  }
}
