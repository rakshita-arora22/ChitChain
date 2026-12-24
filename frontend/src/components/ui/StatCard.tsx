import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import type { Tone } from "../../lib/phase";
import { AnimatedAmount, AnimatedCount } from "./AnimatedNumber";
import { InfoTip } from "./Tooltip";

const ICON_TONE: Record<Tone, string> = {
  neutral: "bg-surface-3 text-muted",
  primary: "bg-primary/12 text-primary-soft",
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-danger/12 text-danger",
  info: "bg-info/12 text-info",
};

export function StatCard({
  label,
  amount,
  count,
  icon,
  tone = "primary",
  hint,
  help,
  suffix,
  className,
}: {
  label: string;
  /** Token amount (bigint base units) — animated. */
  amount?: bigint;
  /** Plain count — animated. */
  count?: number;
  icon?: ReactNode;
  tone?: Tone;
  hint?: ReactNode;
  help?: string;
  /** Unit after a count, e.g. "%". */
  suffix?: string;
  className?: string;
}) {
  return (
    <div className={cn("rounded-card bg-surface p-5 hairline shadow-card", className)}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-muted">
          {label}
          {help && <InfoTip>{help}</InfoTip>}
        </div>
        {icon && <div className={cn("grid size-8 place-items-center rounded-xl", ICON_TONE[tone])}>{icon}</div>}
      </div>
      <div className="mt-3 text-[26px] leading-none font-semibold tracking-tight">
        {amount !== undefined ? <AnimatedAmount value={amount} /> : <AnimatedCount value={count ?? 0} />}
        {suffix && <span className="num">{suffix}</span>}
        {amount !== undefined && <span className="ml-1.5 text-[13px] font-normal text-subtle">mUSDC</span>}
      </div>
      {hint && <div className="mt-2 text-[12.5px] text-subtle">{hint}</div>}
    </div>
  );
}
