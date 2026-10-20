"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { ManageForm, type Field } from "./manage-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/dialog";
export function EditRecord({
  resource,
  rows,
  fields,
}: {
  resource: string;
  rows: Record<string, string | number>[];
  fields: Field[];
}) {
  const t = useTranslations(),
    router = useRouter(),
    [selected, setSelected] = useState(""),
    [busy, setBusy] = useState(false),
    [confirming, setConfirming] = useState(false);
  const row = rows.find((r) => String(r.id) === selected);
  async function remove() {
    if (!row) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/manage/${resource}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setSelected("");
      setConfirming(false);
      router.refresh();
      toast.success(t("saved"));
    } catch (e) {
      toast.error(t(`errors.${e instanceof Error ? e.message : "SERVER_ERROR"}`));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={t("edit")} description={t("editRecordHint")}>
      <div className="stack-sm">
        <label className="field">
          {t("record")}
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">{t("selectOption")}</option>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code ? `${r.code} · ${r.name}` : r.name || r.id}
              </option>
            ))}
          </select>
        </label>
        {row && (
          <>
            <ManageForm key={selected} resource={resource} fields={fields} defaults={row} bare />
            <div className="row" style={{ paddingTop: 8, borderTop: "1px solid var(--border)" }}>
              <Button variant="destructive-ghost" disabled={busy} onClick={() => setConfirming(true)}>
                <Trash2 size={15} aria-hidden />
                {t("delete")}
              </Button>
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={remove}
        busy={busy}
        title={t("delete")}
        description={t("removeConfirm")}
        confirmLabel={t("delete")}
      >
        {row && (
          <div className="subject-box">
            <strong>{String(row.name || row.id)}</strong>
          </div>
        )}
      </ConfirmDialog>
    </Card>
  );
}
