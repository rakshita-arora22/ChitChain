import { cn } from "../../lib/cn";
import { formatUSDC, type FormatOptions } from "../../lib/money";

/** Token amount in Space Grotesk with tabular figures. */
export function Money({ value, className, unit = true, ...opts }: { value: bigint; className?: string; unit?: boolean } & FormatOptions) {
  return (
    <span className={cn("num whitespace-nowrap", className)}>
      {formatUSDC(value, opts)}
      {unit && <span className="ml-1 text-[0.78em] font-normal text-muted">mUSDC</span>}
    </span>
  );
}
