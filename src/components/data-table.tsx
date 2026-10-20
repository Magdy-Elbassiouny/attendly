"use client";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, ArrowUpDown, SearchX } from "lucide-react";
import { Empty } from "./empty";
import { EmptyState } from "./ui/primitives";
import { SearchInput, StatusBadge } from "./ui/controls";
import { cn } from "@/lib/utils";

export interface Column<T> {
  id: string;
  header: React.ReactNode;
  /** Plain-text label shown beside the value when rows stack on phones. */
  label?: string;
  cell: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number | null | undefined;
  className?: string;
  /** Marks the identifying column: shown as the card title on phones. */
  lead?: boolean;
}

/**
 * Enterprise table: optional search over the loaded rows, client-side sorting,
 * toolbar slot for filters, deliberate stacked-card layout below 768px.
 */
export function ResourceTable<T>({
  columns,
  rows,
  rowKey,
  searchText,
  searchPlaceholder,
  filters,
  toolbarEnd,
  empty,
  footer,
  caption,
  hideToolbar = false,
  scopeNote,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  searchText?: (row: T) => string;
  searchPlaceholder?: string;
  filters?: React.ReactNode;
  toolbarEnd?: React.ReactNode;
  empty?: React.ReactNode;
  footer?: React.ReactNode;
  caption?: string;
  hideToolbar?: boolean;
  scopeNote?: React.ReactNode;
}) {
  const t = useTranslations();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ id: string; desc: boolean } | null>(null);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = q && searchText ? rows.filter((r) => searchText(r).toLowerCase().includes(q)) : rows;
    const col = sort && columns.find((c) => c.id === sort.id);
    if (col?.sortValue) {
      const get = col.sortValue;
      list = [...list].sort((a, b) => {
        const x = get(a),
          y = get(b);
        if (x === y) return 0;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        const r =
          typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
        return sort!.desc ? -r : r;
      });
    }
    return list;
  }, [rows, query, sort, columns, searchText]);
  const filtered = query.trim() !== "" && visible.length !== rows.length;
  return (
    <>
      {!hideToolbar && (searchText || filters || toolbarEnd) && (
        <div className="toolbar">
          <div className="toolbar-filters">
            {searchText && (
              <SearchInput
                value={query}
                onChange={setQuery}
                label={searchPlaceholder || t("search")}
                placeholder={searchPlaceholder || t("search")}
              />
            )}
            {filters}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <span className="toolbar-meta" aria-live="polite">
              {filtered
                ? t("resultsFiltered", { shown: String(visible.length), total: String(rows.length) })
                : t("resultsCount", { count: String(rows.length) })}
            </span>
            {toolbarEnd}
          </div>
        </div>
      )}
      {!rows.length ? (
        (empty ?? <Empty compact />)
      ) : !visible.length ? (
        <EmptyState
          compact
          icon={SearchX}
          title={t("noMatches")}
          description={t("noMatchesHint")}
          action={
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setQuery("")}>
              {t("clearSearch")}
            </button>
          }
        />
      ) : (
        <div className="table-wrap table-stack">
          <table>
            {caption && <caption className="sr-only">{caption}</caption>}
            <thead>
              <tr>
                {columns.map((c) => {
                  const active = sort?.id === c.id;
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      className={c.className}
                      aria-sort={active ? (sort!.desc ? "descending" : "ascending") : undefined}
                    >
                      {c.sortValue ? (
                        <button
                          type="button"
                          className="sort-btn"
                          data-active={active}
                          onClick={() =>
                            setSort(
                              !active ? { id: c.id, desc: false } : sort!.desc ? null : { id: c.id, desc: true },
                            )
                          }
                        >
                          {c.header}
                          {active ? (
                            sort!.desc ? (
                              <ArrowDown size={12} aria-hidden />
                            ) : (
                              <ArrowUp size={12} aria-hidden />
                            )
                          ) : (
                            <ArrowUpDown size={12} aria-hidden />
                          )}
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((c) => (
                    <td
                      key={c.id}
                      className={cn(c.className, c.lead && "cell-lead")}
                      data-label={c.lead || c.className?.includes("actions") ? undefined : c.label}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {scopeNote && rows.length > 0 && <div className="table-note">{scopeNote}</div>}
      {footer}
    </>
  );
}

export type TableRow = Record<string, string | number | null>;
const STATUS_KEYS = ["status", "state", "role"];

/** Simple translated table for server-rendered pages (rows are plain records). */
export function DataTable({
  rows,
  columns,
  footer,
}: {
  rows: TableRow[];
  columns: { key: string; label: string }[];
  footer?: React.ReactNode;
}) {
  const t = useTranslations();
  const defs: Column<TableRow>[] = columns.map((c, i) => ({
    id: c.key,
    header: t(c.label),
    label: t(c.label),
    lead: i === 0,
    sortValue: (r) => r[c.key],
    cell: (r) =>
      STATUS_KEYS.includes(c.key) && r[c.key] ? (
        <StatusBadge status={String(r[c.key])} />
      ) : i === 0 ? (
        <strong className="strong">{String(r[c.key] ?? "—")}</strong>
      ) : (
        <span className={typeof r[c.key] === "number" ? "num" : undefined}>{String(r[c.key] ?? "—")}</span>
      ),
  }));
  return (
    <ResourceTable
      columns={defs}
      rows={rows.map((r, i): TableRow => ({ ...r, __key: i }))}
      rowKey={(r) => String(r.__key)}
      searchText={(r) => columns.map((c) => r[c.key] ?? "").join(" ")}
      scopeNote={t("pageScopeNote")}
      footer={footer}
    />
  );
}
