/**
 * Calendar helpers. Days are "YYYY-MM-DD" strings in the university timezone, so the same lecture
 * lands on the same day for everyone, whatever their device's timezone.
 */

/** A UTC instant -> its local date ("YYYY-MM-DD"), time ("HH:MM") and weekday (0 = Sunday) in `tz`. */
export function zoned(iso: string | Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}`, weekday };
}

/** Calendar arithmetic on "YYYY-MM-DD" (timezone-free, noon UTC avoids DST edges). */
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekdayOf(day: string) {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}
/** The first day of the week containing `day`; Egyptian universities start the week on Saturday. */
export function startOfWeek(day: string, weekStartsOn = 6) {
  return addDays(day, -((weekdayOf(day) - weekStartsOn + 7) % 7));
}
/** The 6-week grid (42 days) shown for the month containing `day`. */
export function monthGrid(day: string, weekStartsOn = 6) {
  const first = `${day.slice(0, 7)}-01`;
  const start = startOfWeek(first, weekStartsOn);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
export function addMonths(day: string, n: number) {
  const [y, m] = day.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  return d.toISOString().slice(0, 10);
}
export function isDay(value: string | undefined): value is string {
  // Shape and a real calendar day (rejects 2026-02-30, which Date would roll over).
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
}
