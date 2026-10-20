import { StatCardSkeleton } from "@/components/ui/primitives";
export default function Loading() {
  return (
    <div className="stack" aria-busy="true" aria-live="polite">
      <div className="stack-sm" style={{ maxWidth: 420 }}>
        <span className="skeleton" style={{ height: 12, width: 90 }} />
        <span className="skeleton" style={{ height: 26, width: "70%" }} />
        <span className="skeleton" style={{ height: 14, width: "90%" }} />
      </div>
      <div className="kpi-grid">
        {Array.from({ length: 5 }, (_, i) => (
          <StatCardSkeleton key={i} />
        ))}
      </div>
      <div className="grid grid-3">
        <span className="skeleton span-2" style={{ height: 340, borderRadius: 12 }} />
        <span className="skeleton" style={{ height: 340, borderRadius: 12 }} />
      </div>
    </div>
  );
}
