"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { post } from "@/lib/http-client";
import { Switch } from "@/components/ui/controls";

/**
 * A lecturer's on/off switch for a course's attendance. Turning it on also opens student
 * registration; turning it off blocks starting lectures and new check-ins.
 */
export function AttendanceSwitch({
  courseId,
  enabled,
  showLabel = true,
}: {
  courseId: string;
  enabled: boolean;
  showLabel?: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [busy, setBusy] = useState(false);
  return (
    <Switch
      checked={on}
      disabled={busy}
      showLabel={showLabel}
      label={on ? t("attendanceOpen") : t("attendanceClosed")}
      onChange={async (next) => {
        setBusy(true);
        setOn(next);
        try {
          await post("/api/courses/attendance", { course_id: courseId, enabled: next });
          toast.success(next ? t("attendanceTurnedOn") : t("attendanceTurnedOff"));
          router.refresh();
        } catch {
          setOn(!next);
          toast.error(t("errors.SERVER_ERROR"));
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
