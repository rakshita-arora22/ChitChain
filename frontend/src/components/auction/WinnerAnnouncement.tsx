import { motion, useReducedMotion } from "framer-motion";
import { Trophy } from "lucide-react";
import type { GroupDetail } from "../../data/types";
import { sameAddress } from "../../lib/groups";
import { formatUSDC } from "../../lib/money";
import { AddressChip, Button, Modal } from "../ui";
import { PayoutBreakdown } from "./PayoutBreakdown";

/** Shown once when a round settles while you're watching. */
export function WinnerAnnouncement({ g, round, account, onClose }: { g: GroupDetail; round: number | null; account: string | null; onClose: () => void }) {
  const reduce = useReducedMotion();
  const r = round ? g.rounds.find((x) => x.round === round) : undefined;
  const winner = r ? g.members.find((m) => sameAddress(m.account, r.winner)) : undefined;
  const mine = r && sameAddress(r.winner, account);
  return (
    <Modal open={!!r} onClose={onClose} title={`Round ${round} settled`} size="md" footer={<Button onClick={onClose}>Continue</Button>}>
      {r && (
        <div>
          <div className="relative flex flex-col items-center py-4 text-center">
            {!reduce &&
              Array.from({ length: 14 }, (_, i) => (
                <motion.span
                  key={i}
                  aria-hidden
                  className="absolute top-12 size-1.5 rounded-full"
                  style={{ background: i % 3 === 0 ? "var(--color-success)" : i % 3 === 1 ? "var(--color-primary)" : "var(--color-warning)" }}
                  initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                  animate={{ x: Math.cos((i / 14) * Math.PI * 2) * 120, y: Math.sin((i / 14) * Math.PI * 2) * 70 - 10, opacity: 0, scale: 0.4 }}
                  transition={{ duration: 1.2, delay: 0.35, ease: "easeOut" }}
                />
              ))}
            <motion.div
              initial={reduce ? false : { scale: 0.3, rotate: -20, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 220, damping: 14 }}
              className="grid size-20 place-items-center rounded-full bg-warning/15 text-warning ring-1 ring-warning/40"
            >
              <Trophy className="size-9" />
            </motion.div>
            <motion.div initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
              <p className="mt-5 text-[13px] text-muted">{mine ? "You won this round" : "Winner"}</p>
              <div className="mt-1 flex justify-center">
                <AddressChip address={r.winner} you={!!mine} />
              </div>
              <p className="num mt-3 text-3xl font-semibold">{formatUSDC(r.grossPayout)} <span className="text-base font-normal text-muted">mUSDC gross</span></p>
              <p className="mt-1 text-[13px] text-muted">{r.discount > 0n ? `Winning discount ${formatUSDC(r.discount)} mUSDC` : "No bids were revealed: first eligible member in join order, at zero discount"}</p>
            </motion.div>
          </div>
          <PayoutBreakdown r={r} cfg={g.config} winner={winner} className="mt-2" />
        </div>
      )}
    </Modal>
  );
}
