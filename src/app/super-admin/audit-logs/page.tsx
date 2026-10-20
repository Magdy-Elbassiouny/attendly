import { requireSuperAdmin } from "@/lib/auth/session";
import { AuditLogsView, type AuditRecord } from "@/features/super-admin/audit-logs/audit-logs-view";

export const dynamic = "force-dynamic";

export default async function SuperAdminAuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; action?: string; resource?: string }>;
}) {
  const { db } = await requireSuperAdmin();
  const query = await searchParams;
  const page = Math.max(0, parseInt(query.page || "0", 10));
  const pageSize = 25;

  let auditQuery = db
    .from("audit_logs")
    .select(
      `
      id,
      actor_id,
      action,
      resource,
      resource_id,
      details,
      created_at,
      profiles!audit_logs_actor_id_fkey (
        full_name,
        email,
        role
      )
    `,
      { count: "exact" },
    )
    .order("created_at", { ascending: false });

  if (query.action) auditQuery = auditQuery.eq("action", query.action);
  if (query.resource) auditQuery = auditQuery.eq("resource", query.resource);

  const [{ data: logs, count }, { data: settings }] = await Promise.all([
    auditQuery.range(page * pageSize, page * pageSize + pageSize - 1),
    db.from("system_settings").select("timezone").eq("id", true).single(),
  ]);

  const auditRecords: AuditRecord[] = (logs || []).map((l) => {
    const prof = l.profiles as unknown as { full_name: string; email: string; role: string } | null;
    return {
      id: l.id,
      actor_id: l.actor_id,
      action: l.action,
      resource: l.resource,
      resource_id: l.resource_id,
      details: l.details as Record<string, unknown> | null,
      created_at: l.created_at,
      profiles: prof,
    };
  });

  const tz = settings?.timezone || "Africa/Cairo";

  return (
    <AuditLogsView
      initialLogs={auditRecords}
      totalCount={count || 0}
      currentPage={page}
      timezone={tz}
      query={{ action: query.action, resource: query.resource }}
    />
  );
}
