export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse">
      <div className="h-3 w-24 rounded bg-surface-2" />
      <div className="mt-4 h-8 w-64 rounded bg-surface-2" />
      <div className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 bg-background" />)}
      </div>
      <div className="mt-6 h-64 rounded-xl border border-border bg-surface" />
    </div>
  );
}
