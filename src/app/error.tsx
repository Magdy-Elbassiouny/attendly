"use client";
import { ErrorState } from "@/components/error-state";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="center-page">
      <ErrorState reset={reset} />
    </main>
  );
}
