import "server-only";
import { cookies } from "next/headers";

export type Locale = "ar" | "en";

/** The viewer's language, from the same cookie the root layout uses. */
export async function requestLocale(): Promise<Locale> {
  return (await cookies()).get("locale")?.value === "ar" ? "ar" : "en";
}

type Named = { name?: string | null; name_en?: string | null };

/** `name` holds the Arabic name; `name_en` the optional English one. Falls back to whichever exists. */
export function localName(row: Named | Named[] | null | undefined, locale: Locale) {
  const r = Array.isArray(row) ? row[0] : row;
  if (!r) return undefined;
  return (locale === "en" ? r.name_en || r.name : r.name || r.name_en) || undefined;
}

/** Replaces `name` with the localized name; the stored Arabic name stays in `name_ar` for edit forms. */
export function localizeRows<T extends Named>(rows: T[], locale: Locale) {
  return rows.map((r) => ({ ...r, name: localName(r, locale) || "", name_ar: r.name ?? "" }));
}
