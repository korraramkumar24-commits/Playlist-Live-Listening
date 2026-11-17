export default function Skeleton({ className = '' }) {
  return (
    <div aria-hidden="true" className={`animate-pulse rounded-xl bg-white/[.07] ${className}`} />
  );
}

export function CardSkeleton() {
  return (
    <div className="rounded-2xl border border-white/[.06] bg-panel p-4">
      <Skeleton className="aspect-[1.3] w-full rounded-xl" />
      <Skeleton className="mt-4 h-4 w-2/3" />
      <Skeleton className="mt-2 h-3 w-1/2" />
    </div>
  );
}
