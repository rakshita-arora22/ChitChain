import { useId, useState, type ReactNode } from "react";
import { HelpCircle } from "lucide-react";
import { cn } from "../../lib/cn";

/** Hover/focus tooltip. Wrap the trigger; it must be focusable for keyboard users. */
export function Tooltip({ content, children, side = "top", className }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom"; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span
      className={cn("relative inline-flex", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {/* Rendered only while open: a hidden tooltip near the screen edge would otherwise widen the page. */}
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cn(
            "pointer-events-none absolute left-1/2 z-40 w-max max-w-[min(16rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl bg-surface-3 px-3 py-2 text-left text-[12px] leading-relaxed font-normal text-text shadow-raised ring-1 ring-line-strong",
            side === "top" ? "bottom-full mb-2" : "top-full mt-2",
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}

/** Small "?" next to a financial term, explaining it. */
export function InfoTip({ children, label = "What does this mean?" }: { children: ReactNode; label?: string }) {
  return (
    <Tooltip content={children}>
      <button type="button" aria-label={label} className="text-subtle transition-colors hover:text-muted">
        <HelpCircle className="size-3.5" />
      </button>
    </Tooltip>
  );
}

/** Plain-English definitions shared by every screen (spec 9.4). */
export const TERMS = {
  pot: "Everyone's contributions for one round: members × contribution.",
  discount: "What the winner gives up to take the pot early. The highest discount bid wins.",
  dividend: "The winning discount, minus the organizer's commission, shared equally by all members as credit against their next contribution.",
  commission: "The organizer's fee, taken as a percentage of the winning discount (never of the pot).",
  retention: "Part of the winner's payout held as security until the cycle ends, so a winner can't stop paying.",
  collateral: "A deposit made when joining. It covers missed payments and is returned at the end.",
  credit: "Dividend you've earned that's applied to your next contribution automatically.",
  debt: "Anything you owe that collateral couldn't cover. It's taken from your payouts first.",
  bond: "The organizer's own guarantee deposit. It covers members' missed dues if their collateral runs out.",
  shortfall: "Dues nobody could cover. It reduces that round's payout.",
} as const;
