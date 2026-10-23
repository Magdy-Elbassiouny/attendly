"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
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
  name_en?: string | null;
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
        <Section resource="departments" title={t("departmentsList")} icon={School} items={departments} placeholder={t("departmentPlaceholder")} placeholderEn={t("departmentPlaceholderEn")} />
        <Section resource="academic_levels" title={t("academic_levels")} icon={Layers} items={levels} placeholder={t("levelPlaceholder")} placeholderEn={t("levelPlaceholderEn")} />
        <Section resource="academic_terms" title={t("academic_terms")} icon={CalendarRange} items={terms} placeholder={t("termPlaceholder")} placeholderEn={t("termPlaceholderEn")} withYear />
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
  placeholderEn,
  withYear = false,
}: {
  resource: Resource;
  title: string;
  icon: LucideIcon;
  items: AcademicItem[];
  placeholder: string;
  placeholderEn: string;
  withYear?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const shown = (item: AcademicItem) => (locale === "en" ? item.name_en || item.name : item.name);
  const defaultYear = (() => {
    const y = new Date().getFullYear();
    return `${y}/${y + 1}`;
  })();
  const [name, setName] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [year, setYear] = useState(defaultYear);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<AcademicItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editNameEn, setEditNameEn] = useState("");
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
          const values: Record<string, string> = { name: name.trim(), name_en: nameEn.trim() };
          if (withYear) values.academic_year = year.trim();
          save(values, () => {
            setName("");
            setNameEn("");
          });
        }}
      >
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={placeholder}
          aria-label={t("arabicName")}
          dir="rtl"
          lang="ar"
          maxLength={120}
          required
        />
        <input
          className="input"
          value={nameEn}
          onChange={(e) => setNameEn(e.target.value)}
          placeholder={placeholderEn}
          aria-label={t("englishName")}
          dir="ltr"
          lang="en"
          maxLength={120}
        />
        <div className="row row-nowrap" style={{ gap: 8, justifyContent: "flex-end" }}>
          {withYear && (
            <input
              className="input grow"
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
                  {shown(item)}
                </strong>
                <span className="text-xs muted">
                  {[locale === "en" ? (item.name_en ? item.name : "") : item.name_en, item.academic_year, item.usage ? t("usedBy", { count: String(item.usage) }) : t("notUsed")]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${t("rename")}: ${shown(item)}`}
                title={t("rename")}
                onClick={() => {
                  setEditing(item);
                  setEditName(item.name);
                  setEditNameEn(item.name_en || "");
                  setEditYear(item.academic_year || defaultYear);
                }}
              >
                <Pencil size={14} />
              </Button>
              <Button
                variant="destructive-ghost"
                size="icon-sm"
                aria-label={`${t("delete")}: ${shown(item)}`}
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
        description={editing ? shown(editing) : undefined}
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
            const values: Record<string, string> = {
              id: editing.id,
              name: editName.trim(),
              name_en: editNameEn.trim(),
            };
            if (withYear) values.academic_year = editYear.trim();
            save(values, () => setEditing(null));
          }}
        >
          <FormField label={t("arabicName")} htmlFor={`edit-${resource}-name`}>
            <input
              id={`edit-${resource}-name`}
              className="input"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              dir="rtl"
              lang="ar"
              maxLength={120}
              required
            />
          </FormField>
          <FormField
            label={t("englishName")}
            htmlFor={`edit-${resource}-name-en`}
            hint={t("englishNameHint")}
            optional
          >
            <input
              id={`edit-${resource}-name-en`}
              className="input"
              value={editNameEn}
              onChange={(e) => setEditNameEn(e.target.value)}
              dir="ltr"
              lang="en"
              maxLength={120}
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
            <strong>{shown(deleting)}</strong>
          </div>
        )}
      </ConfirmDialog>
    </Card>
  );
}
