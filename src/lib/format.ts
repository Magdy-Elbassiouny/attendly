/** Locale-aware formatting with Latin digits so tables and charts align. */
export function numberLocale(locale: string) {
  return `${locale}-u-nu-latn`;
}
export function formatNumber(value: number | null | undefined, locale: string) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat(numberLocale(locale)).format(value);
}
export function formatDateTime(
  value: string | null | undefined,
  locale: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(numberLocale(locale), { timeZone, ...options }).format(new Date(value));
}
export function percent(part: number, whole: number) {
  return whole > 0 ? Math.round((part * 100) / whole) : null;
}
/** UTC instant of the most recent local midnight in the given IANA time zone. */
export function startOfDayIn(timeZone: string, now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const midnightUtc = new Date(`${ymd}T00:00:00Z`);
  const local = new Date(midnightUtc.toLocaleString("en-US", { timeZone }));
  const utc = new Date(midnightUtc.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(midnightUtc.getTime() - (local.getTime() - utc.getTime()));
}
/** ISO timestamp for `days` days before now. */
export function daysAgoIso(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}
