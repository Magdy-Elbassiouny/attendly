"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileSearch, ShieldCheck } from "lucide-react";
import { ResourceTable, type Column } from "@/components/data-table";
import { Avatar, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Pagination } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";

export interface AuditRecord {
  id: number;
  actor_id: string | null;
  action: string;
  resource: string;
  resource_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
  profiles: { full_name: string; email: string; role: string } | null;
}

function actionTone(action: string) {
  if (/ACTIVATED|ENABLED|CREATE|ASSIGNED/.test(action) && !/DEACTIVATED|DISABLED/.test(action)) return "badge-success";
  if (/DEACTIVATED|DISABLED|DELETE|CANCEL|REMOVED/.test(action)) return "badge-danger";
  if (/UPDATE|ROLE|SESSION|SETTINGS/.test(action)) return "badge-warning";
  return "badge-info";
}

export function AuditLogsView({
  initialLogs,
  totalCount,
  currentPage,
  timezone,
  query = {},
}: {
  initialLogs: AuditRecord[];
  totalCount: number;
  currentPage: number;
  timezone: string;
  query?: Record<string, string | undefined>;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const [actionFilter, setActionFilter] = useState("");
  const [resourceFilter, setResourceFilter] = useState("");
  const [inspecting, setInspecting] = useState<AuditRecord | null>(null);

  const actions = useMemo(() => [...new Set(initialLogs.map((l) => l.action))].sort(), [initialLogs]);
  const resources = useMemo(() => [...new Set(initialLogs.map((l) => l.resource))].sort(), [initialLogs]);
  const filtered = initialLogs.filter(
    (log) => (!actionFilter || log.action === actionFilter) && (!resourceFilter || log.resource === resourceFilter),
  );

  const columns: Column<AuditRecord>[] = [
    {
      id: "action",
      header: t("action"),
      lead: true,
      sortValue: (l) => l.action,
      cell: (l) => (
        <span className={`badge badge-dot ${actionTone(l.action)}`} dir="ltr">
          {l.action}
        </span>
      ),
    },
    {
      id: "actor",
      header: t("actor"),
      label: t("actor"),
      sortValue: (l) => l.profiles?.full_name,
      cell: (l) =>
        l.profiles ? (
          <div className="cell-primary">
            <Avatar name={l.profiles.full_name} size="sm" />
            <div style={{ minWidth: 0 }}>
              <strong>{l.profiles.full_name}</strong>
              <span className="cell-sub">{t(l.profiles.role)}</span>
            </div>
          </div>
        ) : (
          <span className="subtle">{t("systemActor")}</span>
        ),
    },
    {
      id: "resource",
      header: t("resource"),
      label: t("resource"),
      sortValue: (l) => l.resource,
      cell: (l) => (
        <div style={{ minWidth: 0 }} dir="ltr">
          <span className="code-tag">{l.resource}</span>
          {l.resource_id && (
            <span className="cell-sub mono" title={l.resource_id}>
              {l.resource_id.length > 18 ? `${l.resource_id.slice(0, 18)}…` : l.resource_id}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "time",
      header: t("timestamp"),
      label: t("timestamp"),
      sortValue: (l) => l.created_at,
      cell: (l) => <span className="num text-sm">{formatDateTime(l.created_at, locale, timezone)}</span>,
    },
    {
      id: "actions",
      header: <span className="sr-only">{t("actions")}</span>,
      className: "actions",
      cell: (l) =>
        l.details ? (
          <Button variant="ghost" size="sm" onClick={() => setInspecting(l)}>
            <FileSearch size={14} aria-hidden />
            {t("details")}
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="stack">
      <PageHeader eyebrow={t("navSystem")} title={t("auditLogs")} description={t("auditLogsDescription", { tz: timezone })} />

      <Card flush>
        <ResourceTable
          columns={columns}
          rows={filtered}
          rowKey={(l) => String(l.id)}
          caption={t("auditLogs")}
          searchText={(l) => `${l.action} ${l.resource} ${l.resource_id || ""} ${l.profiles?.full_name || ""}`}
          searchPlaceholder={t("searchLogs")}
          filters={
            <>
              <select
                className="select"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                aria-label={t("action")}
              >
                <option value="">{t("allActions")}</option>
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={resourceFilter}
                onChange={(e) => setResourceFilter(e.target.value)}
                aria-label={t("resource")}
              >
                <option value="">{t("allResources")}</option>
                {resources.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </>
          }
          empty={
            <EmptyState
              icon={ShieldCheck}
              title={initialLogs.length ? t("noMatches") : t("noAuditEvents")}
              description={initialLogs.length ? t("noMatchesHint") : t("noAuditEventsHint")}
            />
          }
          scopeNote={t("pageScopeNote")}
          footer={<Pagination page={currentPage} count={totalCount} query={query} />}
        />
      </Card>

      <Dialog
        open={!!inspecting}
        onClose={() => setInspecting(null)}
        title={t("details")}
        description={inspecting ? `${inspecting.action} · ${formatDateTime(inspecting.created_at, locale, timezone)}` : undefined}
        icon={FileSearch}
        size="lg"
        footer={<Button onClick={() => setInspecting(null)}>{t("done")}</Button>}
      >
        {inspecting && (
          <>
            <dl className="kv">
              <div>
                <dt>{t("actor")}</dt>
                <dd>{inspecting.profiles?.full_name || t("systemActor")}</dd>
              </div>
              <div>
                <dt>{t("resource")}</dt>
                <dd dir="ltr">
                  {inspecting.resource}
                  {inspecting.resource_id ? ` · ${inspecting.resource_id}` : ""}
                </dd>
              </div>
            </dl>
            <pre className="code-block">{JSON.stringify(inspecting.details, null, 2)}</pre>
          </>
        )}
      </Dialog>
    </div>
  );
}
