import { cn } from "../../lib/cn";
import { useChainNow } from "../../web3/clock";

/** Time left until `target` (unix seconds), driven by the chain-synced clock. */
export function Countdown({
  target,
  size = "md",
  className,
  expiredLabel = "Now",
}: {
  target: number;
  size?: "sm" | "md" | "xl";
  className?: string;
  expiredLabel?: string;
}) {
  const now = useChainNow();
  const left = Math.max(0, target - now);
  if (left === 0) return <span className={cn("num", className)}>{expiredLabel}</span>;
  const d = Math.floor(left / 86400);
  const h = Math.floor((left % 86400) / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  const pad = (x: number) => String(x).padStart(2, "0");
  const text = d > 0 ? `${d}d ${pad(h)}h ${pad(m)}m` : h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  return (
    <span
      className={cn("num", size === "xl" ? "text-5xl font-semibold tracking-tight sm:text-6xl" : size === "sm" ? "text-[13px]" : "text-base font-medium", className)}
      aria-label={`${d ? `${d} days ` : ""}${h ? `${h} hours ` : ""}${m} minutes ${s} seconds left`}
      role="timer"
    >
      {text}
    </span>
  );
}
