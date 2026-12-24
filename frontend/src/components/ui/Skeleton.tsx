import { cn } from "../../lib/cn";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "animate-shimmer rounded-lg bg-[length:200%_100%]",
        "bg-[linear-gradient(90deg,var(--color-surface-2)_0%,var(--color-surface-3)_50%,var(--color-surface-2)_100%)]",
        className,
      )}
    />
  );
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div className="rounded-card bg-surface p-5 hairline" aria-busy="true" aria-label="Loading">
      <Skeleton className="mb-4 h-5 w-2/5" />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("mb-2.5 h-3.5", i % 2 ? "w-3/5" : "w-4/5")} />
      ))}
      <Skeleton className="mt-4 h-2 w-full" />
    </div>
  );
}
