"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { post } from "@/lib/http-client";
import { Button } from "@/components/ui/button";

export function SignOutButton({ label }: { label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        await post("/api/auth/logout", {}).catch(() => {});
        router.replace("/login");
        router.refresh();
      }}
    >
      <LogOut size={16} aria-hidden />
      {label}
    </Button>
  );
}
