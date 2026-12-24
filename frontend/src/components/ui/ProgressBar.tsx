import { cn } from "../../lib/cn";
import type { Tone } from "../../lib/phase";

const FILL: Record<Tone, string> = {
  neutral: "bg-subtle",
  primary: "bg-gradient-to-r from-primary-strong to-primary-soft",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
};

/** `value` is 0..1. */
export function ProgressBar({
  value,
  tone = "primary",
  size = "md",
  label,
  className,
}: {
  value: number;
  tone?: Tone;
  size?: "sm" | "md";
  label?: string;
  className?: string;
}) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
      className={cn("w-full overflow-hidden rounded-full bg-surface-3", size === "sm" ? "h-1.5" : "h-2", className)}
    >
      <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", FILL[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

export interface Segment {
  label: string;
  value: bigint;
  tone: Tone;
}

/** Proportional bar for bigint amounts (e.g. collateral: locked / seized / free). */
export function SegmentedBar({ segments, className }: { segments: Segment[]; className?: string }) {
  const total = segments.reduce((a, s) => a + s.value, 0n);
  return (
    <div className={cn("flex h-3 w-full overflow-hidden rounded-full bg-surface-3", className)} role="img" aria-label={segments.map((s) => s.label).join(", ")}>
      {total > 0n &&
        segments
          .filter((s) => s.value > 0n)
          .map((s) => (
            <div
              key={s.label}
              title={s.label}
              className={cn("h-full first:rounded-l-full last:rounded-r-full", FILL[s.tone])}
              style={{ width: `${Number((s.value * 10_000n) / total) / 100}%` }}
            />
          ))}
    </div>
  );
}
