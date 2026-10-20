"use client";
import { useSyncExternalStore } from "react";

/** Shared chart styling so every Recharts surface speaks the same visual language. */
export const STATUS_COLORS = {
  present: "var(--status-present)",
  late: "var(--status-late)",
  absent: "var(--status-absent)",
  excused: "var(--status-excused)",
} as const;
export const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)"];

export const axisProps = {
  stroke: "var(--border)",
  tick: { fill: "var(--text-muted)", fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;
export const gridProps = {
  stroke: "var(--chart-grid)",
  strokeDasharray: "3 4",
  vertical: false,
} as const;
export const chartMargin = { top: 8, right: 8, left: -18, bottom: 0 };

function subscribe(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** True when the user asked the OS to minimise motion. */
export function useReducedMotion() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  );
}

type Payload = { name?: string; value?: number | string; color?: string; dataKey?: string | number };
export function ChartTooltip({
  active,
  payload,
  label,
  suffix = "",
  labelFormatter,
}: {
  active?: boolean;
  payload?: Payload[];
  label?: string | number;
  suffix?: string;
  labelFormatter?: (label: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      {label !== undefined && label !== "" && (
        <div className="chart-tooltip-label">
          {labelFormatter ? labelFormatter(String(label)) : label}
        </div>
      )}
      {payload.map((p) => (
        <div className="chart-tooltip-row" key={String(p.dataKey ?? p.name)}>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: p.color }} />
            {p.name}
          </span>
          <strong>
            {typeof p.value === "number" ? p.value.toLocaleString() : p.value}
            {suffix}
          </strong>
        </div>
      ))}
    </div>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span className="legend-item" key={i.label}>
          <span className="legend-swatch" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Formats ISO day / week / month keys from the database for chart axes. */
export function formatDateKey(value: string, locale: string, kind: "day" | "month" = "day") {
  const date = new Date(kind === "month" ? `${value}-01T00:00:00Z` : `${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...(kind === "month" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" }),
  }).format(date);
}
