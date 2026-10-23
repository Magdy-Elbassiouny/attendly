"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<string, string> = {
  present: "badge-success",
  active: "badge-success",
  late: "badge-warning",
  paused: "badge-warning",
  absent: "badge-danger",
  cancelled: "badge-danger",
  inactive: "badge-danger",
  scheduled: "badge-info",
  closed: "badge-neutral",
  excused: "badge-neutral",
};

/** Attendance / session / account status with a consistent colour language. */
export function StatusBadge({
  status,
  label,
  live = false,
}: {
  status: string;
  label?: React.ReactNode;
  live?: boolean;
}) {
  const t = useTranslations();
  return (
    <span
      className={cn(
        "badge",
        STATUS_TONE[status] || "badge-neutral",
        live ? "badge-live" : "badge-dot",
      )}
    >
      {label ?? t(status)}
    </span>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn("input-wrap", className)}>
      <Search size={15} className="input-icon" aria-hidden />
      <input
        type="search"
        className="search"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  showLabel = true,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  showLabel?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={showLabel ? undefined : label}
      className="switch"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track" aria-hidden />
      {showLabel && <span>{label}</span>}
    </button>
  );
}

/** Server-paginated navigation (25 rows per page by default). */
export function Pagination({
  page,
  count,
  pageSize = 25,
  query = {},
  note,
}: {
  page: number;
  count: number;
  pageSize?: number;
  query?: Record<string, string | undefined>;
  note?: React.ReactNode;
}) {
  const t = useTranslations();
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const href = (n: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v && k !== "page") params.set(k, v);
    if (n > 0) params.set("page", String(n));
    const s = params.toString();
    return s ? `?${s}` : "?";
  };
  const from = count === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(count, (page + 1) * pageSize);
  // Nothing to page through: an empty list shows its empty state instead.
  if (count === 0 && page === 0) return null;
  const singlePage = pages === 1 && page === 0;
  return (
    <nav className="pagination" aria-label={t("pagination")}>
      <span>
        {note ??
          t("showingRange", {
            from: String(from),
            to: String(to),
            total: String(count),
          })}
      </span>
      {!singlePage && (
        <div className="row">
          <span className="hide-sm">
            {t("pageOf", { page: String(page + 1), pages: String(pages) })}
          </span>
          {page > 0 ? (
            <Link className="btn btn-outline btn-sm" href={href(page - 1)} rel="prev">
              <ChevronLeft size={14} className="flip-rtl" aria-hidden />
              {t("previous")}
            </Link>
          ) : (
            <span className="btn btn-outline btn-sm" aria-disabled="true">
              <ChevronLeft size={14} className="flip-rtl" aria-hidden />
              {t("previous")}
            </span>
          )}
          {(page + 1) * pageSize < count ? (
            <Link className="btn btn-outline btn-sm" href={href(page + 1)} rel="next">
              {t("next")}
              <ChevronRight size={14} className="flip-rtl" aria-hidden />
            </Link>
          ) : (
            <span className="btn btn-outline btn-sm" aria-disabled="true">
              {t("next")}
              <ChevronRight size={14} className="flip-rtl" aria-hidden />
            </span>
          )}
        </div>
      )}
    </nav>
  );
}

export function FormField({
  label,
  hint,
  error,
  htmlFor,
  optional,
  className,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  htmlFor?: string;
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations();
  return (
    <div className={cn("field", className)}>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
        {optional && <span className="optional"> · {t("optional")}</span>}
      </label>
      {children}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : (
        hint && <span className="field-hint">{hint}</span>
      )}
    </div>
  );
}
