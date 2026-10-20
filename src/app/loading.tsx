import { StatCardSkeleton } from "@/components/ui/primitives";
export default function Loading() {
  return (
    <main className="app-content" aria-busy="true" aria-live="polite">
      <div className="stack">
        <div className="stack-sm" style={{ maxWidth: 420 }}>
          <span className="skeleton" style={{ height: 12, width: 90 }} />
          <span className="skeleton" style={{ height: 26, width: "70%" }} />
          <span className="skeleton" style={{ height: 14, width: "90%" }} />
        </div>
        <div className="kpi-grid cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <StatCardSkeleton key={i} />
          ))}
        </div>
        <span className="skeleton" style={{ height: 320, borderRadius: 12 }} />
      </div>
    </main>
  );
}
