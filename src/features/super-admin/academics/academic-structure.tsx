"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarRange, Layers, Pencil, Plus, School, Trash2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { FormField } from "@/components/ui/controls";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export interface AcademicItem {
  id: string;
  name: string;
  academic_year?: string;
  usage: number;
}

type Resource = "departments" | "academic_levels" | "academic_terms";

/** Add, rename and remove departments, academic levels and terms. */
export function AcademicStructure({
  departments,
  levels,
  terms,
}: {
  departments: AcademicItem[];
  levels: AcademicItem[];
  terms: AcademicItem[];
}) {
  const t = useTranslations();
  return (
    <div className="stack">
      <PageHeader eyebrow={t("navAcademics")} title={t("departments")} description={t("academicsDescription")} />
      <div className="grid grid-3">
        <Section resource="departments" title={t("departmentsList")} icon={School} items={departments} placeholder={t("departmentPlaceholder")} />
        <Section resource="academic_levels" title={t("academic_levels")} icon={Layers} items={levels} placeholder={t("levelPlaceholder")} />
        <Section resource="academic_terms" title={t("academic_terms")} icon={CalendarRange} items={terms} placeholder={t("termPlaceholder")} withYear />
      </div>
      <p className="note">{t("academicsNote")}</p>
    </div>
  );
}

function Section({
  resource,
  title,
  icon: Icon,
  items,
  placeholder,
  withYear = false,
}: {
  resource: Resource;
  title: string;
  icon: LucideIcon;
  items: AcademicItem[];
  placeholder: string;
  withYear?: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const defaultYear = (() => {
    const y = new Date().getFullYear();
    return `${y}/${y + 1}`;
  })();
  const [name, setName] = useState("");
  const [year, setYear] = useState(defaultYear);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<AcademicItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editYear, setEditYear] = useState("");
  const [deleting, setDeleting] = useState<AcademicItem | null>(null);

  async function save(values: Record<string, string>, ok: () => void) {
    setBusy(true);
    try {
      await post(`/api/manage/${resource}`, values);
      toast.success(t("saved"));
      ok();
      router.refresh();
    } catch (e) {
      const code = e instanceof Error ? e.message : "SERVER_ERROR";
      toast.error(code === "INVALID_INPUT" ? t("academicSaveFailed") : t(`errors.${code === "RATE_LIMIT" || code === "FORBIDDEN" ? code : "SERVER_ERROR"}`));
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: AcademicItem) {
    setBusy(true);
    try {
      const response = await fetch(`/api/manage/${resource}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      toast.success(t("saved"));
      setDeleting(null);
      router.refresh();
    } catch {
      toast.error(t("academicInUse"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card flush title={title} action={<span className="badge badge-neutral num">{items.length}</span>}>
      <form
        className="card-body stack-sm"
        style={{ borderBottom: "1px solid var(--border)" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          save(withYear ? { name: name.trim(), academic_year: year.trim() } : { name: name.trim() }, () => setName(""));
        }}
      >
        <div className="row row-nowrap" style={{ gap: 8 }}>
          <input
            className="input grow"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            maxLength={120}
            required
          />
          {withYear && (
            <input
              className="input"
              style={{ width: 120 }}
              value={year}
              onChange={(e) => setYear(e.target.value)}
              aria-label={t("academic_year")}
              placeholder="2026/2027"
              dir="ltr"
              minLength={4}
              maxLength={20}
              required
            />
          )}
          <Button type="submit" loading={busy} disabled={!name.trim()}>
            <Plus size={15} aria-hidden />
            {t("add")}
          </Button>
        </div>
      </form>
      {items.length === 0 ? (
        <EmptyState compact icon={Icon} title={t("nothingAddedYet")} />
      ) : (
        <ul className="list">
          {items.map((item) => (
            <li key={item.id}>
              <span className="grow" style={{ minWidth: 0 }}>
                <strong className="truncate" style={{ display: "block", fontWeight: 550 }}>
                  {item.name}
                </strong>
                <span className="text-xs muted">
                  {[item.academic_year, item.usage ? t("usedBy", { count: String(item.usage) }) : t("notUsed")]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${t("rename")}: ${item.name}`}
                title={t("rename")}
                onClick={() => {
                  setEditing(item);
                  setEditName(item.name);
                  setEditYear(item.academic_year || defaultYear);
                }}
              >
                <Pencil size={14} />
              </Button>
              <Button
                variant="destructive-ghost"
                size="icon-sm"
                aria-label={`${t("delete")}: ${item.name}`}
                title={item.usage ? t("academicInUse") : t("delete")}
                disabled={item.usage > 0}
                onClick={() => setDeleting(item)}
              >
                <Trash2 size={14} />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t("rename")}
        description={editing?.name}
        icon={Pencil}
        busy={busy}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={busy}>
              {t("cancelAction")}
            </Button>
            <Button type="submit" form={`edit-${resource}`} loading={busy}>
              {t("save")}
            </Button>
          </>
        }
      >
        <form
          id={`edit-${resource}`}
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (!editing) return;
            const values: Record<string, string> = { id: editing.id, name: editName.trim() };
            if (withYear) values.academic_year = editYear.trim();
            save(values, () => setEditing(null));
          }}
        >
          <FormField label={t("name")} htmlFor={`edit-${resource}-name`}>
            <input
              id={`edit-${resource}-name`}
              className="input"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              maxLength={120}
              required
            />
          </FormField>
          {withYear && (
            <FormField label={t("academic_year")} htmlFor={`edit-${resource}-year`}>
              <input
                id={`edit-${resource}-year`}
                className="input"
                value={editYear}
                onChange={(e) => setEditYear(e.target.value)}
                dir="ltr"
                minLength={4}
                maxLength={20}
                required
              />
            </FormField>
          )}
        </form>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove(deleting)}
        busy={busy}
        title={t("delete")}
        description={t("removeConfirm")}
        confirmLabel={t("delete")}
      >
        {deleting && (
          <div className="subject-box">
            <strong>{deleting.name}</strong>
          </div>
        )}
      </ConfirmDialog>
    </Card>
  );
}
