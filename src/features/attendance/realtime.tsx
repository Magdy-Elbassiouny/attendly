"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { browserClient } from "@/lib/supabase/client";
export function Realtime({ sessionId }: { sessionId?: string }) {
  const router = useRouter(),
    t = useTranslations(),
    [live, setLive] = useState(false);
  useEffect(() => {
    const db = browserClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 500);
    };
    const channel = db
      .channel(`attendance-${sessionId || "overview"}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "attendance_records",
          ...(sessionId ? { filter: `session_id=eq.${sessionId}` } : {}),
        },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "lecture_sessions" },
        refresh,
      )
      .subscribe((status) => {
        setLive(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") refresh();
      });
    const interval = setInterval(refresh, 30000);
    window.addEventListener("online", refresh);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("online", refresh);
      void db.removeChannel(channel);
    };
  }, [router, sessionId]);
  return (
    <span
      className={`badge ${live ? "badge-success badge-live" : "badge-warning badge-dot"}`}
      role="status"
      title={t(live ? "liveHint" : "reconnectingHint")}
    >
      {t(live ? "live" : "reconnecting")}
    </span>
  );
}
