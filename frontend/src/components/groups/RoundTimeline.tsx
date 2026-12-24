import { motion } from "framer-motion";
import { Check, Trophy } from "lucide-react";
import type { GroupDetail } from "../../data/types";
import { cn } from "../../lib/cn";
import { formatUSDC } from "../../lib/money";
import { GroupStatus, PHASE_LABEL, Phase } from "../../lib/phase";
import { shortAddress } from "../ui";

/** Every round as a journey: completed (winner, discount), active (live phase), upcoming. */
export function RoundTimeline({ group, phase, account }: { group: GroupDetail; phase: Phase; account: string | null }) {
  const { state: s } = group;
  const rounds = Array.from({ length: s.totalRounds }, (_, i) => i + 1);
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-2">
      <ol className="flex min-w-max gap-3">
        {rounds.map((r) => {
          const result = group.rounds.find((x) => x.round === r);
          const active = s.status === GroupStatus.Active && r === s.currentRound;
          const done = !!result?.settled;
          const mine = done && account && result!.winner.toLowerCase() === account.toLowerCase();
          return (
            <motion.li
              key={r}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(r * 0.03, 0.4) }}
              className={cn(
                "relative w-44 shrink-0 rounded-card p-4 hairline",
                done && "bg-surface",
                active && "bg-primary/8 shadow-glow",
                !done && !active && "border-dashed bg-transparent",
              )}
              aria-current={active ? "step" : undefined}
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-subtle">Round {r}</span>
                {done && (
                  <span className="grid size-5 place-items-center rounded-full bg-success/15 text-success">
                    <Check className="size-3" />
                  </span>
                )}
                {active && <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden />}
              </div>
              {done ? (
                <>
                  <p className="mt-2 flex items-center gap-1.5 text-sm font-medium">
                    <Trophy className={cn("size-3.5", mine ? "text-warning" : "text-subtle")} aria-hidden />
                    <span className="num">{mine ? "You" : shortAddress(result!.winner)}</span>
                  </p>
                  <p className="mt-1 text-[12px] text-muted">
                    Discount <span className="num text-text">{formatUSDC(result!.discount, { digits: 0 })}</span>
                  </p>
                </>
              ) : active ? (
                <>
                  <p className="mt-2 text-sm font-medium text-primary-soft">{PHASE_LABEL[phase]}</p>
                  <p className="mt-1 text-[12px] text-muted">{r === s.totalRounds ? "Final round, no auction" : "Live now"}</p>
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm font-medium text-subtle">Upcoming</p>
                  <p className="mt-1 text-[12px] text-subtle">{r === s.totalRounds ? "Final round" : "Auction round"}</p>
                </>
              )}
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}
