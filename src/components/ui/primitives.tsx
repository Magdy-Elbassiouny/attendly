import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/* Server-safe presentational primitives (no hooks, no translations). */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("page-header", className)}>
      <div className="page-header-text">
        {back}
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  );
}

export type Tone = "neutral" | "primary" | "success" | "warning" | "danger";

export function StatCard({
  label,
  value,
  icon: Icon,
  meta,
  tone = "neutral",
  href,
  className,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: LucideIcon;
  meta?: React.ReactNode;
  tone?: Tone;
  href?: string;
  className?: string;
}) {
  const body = (
    <>
      <div className="stat-head">
        <span className="stat-label">{label}</span>
        {Icon && (
          <span className="stat-icon" aria-hidden>
            <Icon size={16} />
          </span>
        )}
      </div>
      <div className="stat-value">{value}</div>
      {meta !== undefined && <div className="stat-meta">{meta}</div>}
    </>
  );
  const classes = cn("stat-card", `tone-${tone}`, className);
  return href ? (
    <Link className={classes} href={href}>
      {body}
    </Link>
  ) : (
    <div className={classes}>{body}</div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="stat-card" aria-hidden>
      <span className="skeleton" style={{ width: "60%", height: 14 }} />
      <span className="skeleton" style={{ width: "40%", height: 28 }} />
      <span className="skeleton" style={{ width: "70%", height: 12, marginTop: "auto" }} />
    </div>
  );
}

export function Card({
  title,
  description,
  action,
  children,
  flush = false,
  className,
  bodyClassName,
  as: Tag = "section",
  ...rest
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children?: React.ReactNode;
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  as?: "section" | "div" | "article";
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  const header = (title || action) && (
    <div className="card-header">
      <div className="grow">
        {title && <h2 className="card-title">{title}</h2>}
        {description && <p className="card-description">{description}</p>}
      </div>
      {action}
    </div>
  );
  return (
    <Tag className={cn("card", flush && "card-flush", className)} {...rest}>
      {header}
      {bodyClassName ? <div className={bodyClassName}>{children}</div> : children}
    </Tag>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  tone,
  compact = false,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  tone?: "danger";
  compact?: boolean;
}) {
  return (
    <div
      className={cn("empty-state", compact && "empty-state-compact", tone && `tone-${tone}`)}
      role={tone === "danger" ? "alert" : undefined}
    >
      {Icon && (
        <span className="empty-icon" aria-hidden>
          <Icon size={20} />
        </span>
      )}
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action && <div className="row">{action}</div>}
    </div>
  );
}

export function Progress({
  value,
  tone,
  size,
  label,
}: {
  value: number;
  tone?: "success" | "warning" | "danger";
  size?: "lg";
  label?: string;
}) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      className={cn("progress", size === "lg" && "progress-lg", tone && `tone-${tone}`)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-label={label}
    >
      <span style={{ width: `${v}%` }} />
    </div>
  );
}

export function rateTone(rate: number | null | undefined, threshold = 75) {
  if (rate === null || rate === undefined) return undefined;
  return rate >= threshold ? "success" : rate >= threshold - 15 ? "warning" : "danger";
}

export function Skeleton({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <span className={cn("skeleton", className)} style={style} aria-hidden />;
}

export function Avatar({ name, size }: { name: string; size?: "sm" | "lg" | "xl" }) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join("") || "?";
  return (
    <span className={cn("avatar", size && `avatar-${size}`)} aria-hidden>
      {initials}
    </span>
  );
}

export function Alert({
  tone = "info",
  icon: Icon,
  title,
  children,
  action,
}: {
  tone?: "info" | "success" | "warning" | "danger";
  icon?: LucideIcon;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className={`alert alert-${tone}`} role={tone === "danger" ? "alert" : "status"}>
      {Icon && <Icon size={16} aria-hidden />}
      <div className="grow">
        {title && <div className="alert-title">{title}</div>}
        {children}
      </div>
      {action}
    </div>
  );
}

export function DateTile({ date, locale, timeZone }: { date: string; locale: string; timeZone: string }) {
  const d = new Date(date);
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone }).format(d);
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", timeZone }).format(d);
  return (
    <span className="date-tile" aria-hidden>
      <span>{month}</span>
      <strong>{day}</strong>
    </span>
  );
}
