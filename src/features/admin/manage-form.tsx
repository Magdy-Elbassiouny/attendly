"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, FileUp } from "lucide-react";
import { post } from "@/lib/http-client";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/primitives";
export interface Field {
  key: string;
  type?: string;
  options?: { value: string; label: string }[];
}
export function ManageForm({
  resource,
  fields,
  defaults = {},
  title,
  description,
  bare = false,
}: {
  resource: string;
  fields: Field[];
  defaults?: Record<string, string | number>;
  title?: string;
  description?: string;
  /** Render without its own card (when embedded in another surface). */
  bare?: boolean;
}) {
  const t = useTranslations(),
    router = useRouter(),
    [error, setError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { isSubmitting, isDirty },
  } = useForm<Record<string, string | number>>({ defaultValues: defaults });
  const form = (
    <form
      className="stack-sm no-print"
      onSubmit={handleSubmit(async (values) => {
        setError("");
        try {
          await post(`/api/manage/${resource}`, values);
          toast.success(t("saved"));
          router.refresh();
        } catch (e) {
          setError(e instanceof Error ? e.message : "SERVER_ERROR");
        }
      })}
    >
      {error && (
        <Alert tone="danger" icon={AlertCircle}>
          {t(`errors.${error}`)}
        </Alert>
      )}
      <div className="form-grid">
        {fields.map((f) => (
          <label className={`field ${fields.length === 1 || f.key === "reason" ? "wide" : ""}`} key={f.key}>
            {t(f.key)}
            {f.options ? (
              <select required {...register(f.key)}>
                <option value="">{t("selectOption")}</option>
                {f.options.map((o) => (
                  <option value={o.value} key={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={f.type || "text"}
                required
                maxLength={f.key === "reason" ? 1000 : 200}
                {...register(f.key)}
              />
            )}
          </label>
        ))}
      </div>
      <div className="row end">
        <Button type="submit" loading={isSubmitting} disabled={Object.keys(defaults).length > 0 && !isDirty}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
  if (bare) return form;
  return (
    <Card
      title={title ?? t(resource === "system_settings" ? "settings" : resource)}
      description={description}
      className="no-print"
    >
      {form}
    </Card>
  );
}
export function EnrollmentImport() {
  const t = useTranslations(),
    router = useRouter(),
    [busy, setBusy] = useState(false),
    [file, setFile] = useState("");
  return (
    <Card title={t("importExcel")} description={t("importHint")}>
      <label className="checkbox-row" style={{ alignItems: "center" }}>
        <FileUp size={18} className="muted" aria-hidden />
        <span className="grow">
          <strong>{file || t("chooseFile")}</strong>
          <span>{t(busy ? "importing" : "xlsxOnly")}</span>
        </span>
        <input
          className="sr-only"
          aria-label={t("importExcel")}
          disabled={busy}
          type="file"
          accept=".xlsx"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setFile(f.name);
            setBusy(true);
            try {
              const body = new FormData();
              body.set("file", f);
              const response = await fetch("/api/import", { method: "POST", body });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error);
              toast.success(`${t("saved")} (${result.imported})`);
              router.refresh();
            } catch (err) {
              toast.error(t(`errors.${err instanceof Error ? err.message : "SERVER_ERROR"}`));
            } finally {
              setBusy(false);
              e.target.value = "";
            }
          }}
        />
        {busy && <span className="spinner" aria-hidden />}
      </label>
    </Card>
  );
}
