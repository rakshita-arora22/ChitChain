import type { GroupConfig, MemberInfo, RoundResult } from "../../data/types";
import { cn } from "../../lib/cn";
import { formatUSDC } from "../../lib/money";
import { InfoTip, TERMS } from "../ui";

/** Where one round's pot went, line by line (spec §9.3.5, after settlement). */
export function PayoutBreakdown({ r, cfg, winner, className }: { r: RoundResult; cfg: GroupConfig; winner?: MemberInfo; className?: string }) {
  const netDividend = r.discount > r.commission ? r.discount - r.commission : 0n;
  const claimable = winner?.defaulted ? 0n : r.grossPayout - r.retained;
  const rows: { label: string; value: bigint; help?: string; tone?: string; strong?: boolean }[] = [
    { label: "Winning discount", value: r.discount, help: TERMS.discount },
    { label: "Organizer commission", value: r.commission, help: TERMS.commission },
    { label: "Net dividend (discount − commission)", value: netDividend, help: TERMS.dividend },
    { label: `Dividend per member (×${cfg.memberCount}, incl. penalties)`, value: r.dividendPerMember, tone: "text-success" },
    { label: "Gross payout to winner", value: r.grossPayout, strong: true },
    { label: "Retained as security", value: r.retained, help: TERMS.retention },
    { label: winner?.defaulted ? "Claimable now (defaulted: repays debt, rest held)" : "Claimable now", value: claimable, tone: "text-success", strong: true },
  ];
  if (r.shortfall > 0n) rows.splice(5, 0, { label: "Shortfall (uncovered dues)", value: r.shortfall, help: TERMS.shortfall, tone: "text-danger" });
  return (
    <dl className={cn("divide-y divide-line rounded-control bg-surface-2/50 hairline", className)}>
      {rows.map((x) => (
        <div key={x.label} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
          <dt className="flex items-center gap-1.5 text-muted">
            {x.label}
            {x.help && <InfoTip>{x.help}</InfoTip>}
          </dt>
          <dd className={cn("num", x.strong && "font-semibold", x.tone)}>{formatUSDC(x.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
