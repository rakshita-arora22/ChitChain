import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { motion } from "framer-motion";
import { Banknote, CheckCircle2, Gavel, Hourglass, LogOut, Play, UserPlus, Wallet, XCircle } from "lucide-react";
import type { AccountView, GroupDetail } from "../../data/types";
import { joinBlockReason, sameAddress } from "../../lib/groups";
import { formatUSDC } from "../../lib/money";
import { GroupStatus, Phase } from "../../lib/phase";
import { parseInvitees } from "../../lib/validation";
import {
  addInviteesTx,
  cancelTx,
  claimFinalTx,
  contributeTx,
  joinTx,
  leaveTx,
  settleTx,
  startTx,
  withdrawTx,
} from "../../web3/actions";
import { useTx } from "../../web3/tx";
import { useWallet } from "../../web3/wallet";
import { Button, Countdown, Modal, Tooltip } from "../ui";
import { FaucetButton } from "./FaucetButton";

/**
 * Context-aware actions for a group: the one thing you're expected to do now
 * is the primary button; everything else is secondary.
 */
export function ActionBar({ g, acct, phase }: { g: GroupDetail; acct: AccountView | undefined; phase: Phase }) {
  const w = useWallet();
  const tx = useTx();
  const [params, setParams] = useSearchParams();
  const [inviteOpen, setInviteOpen] = useState(false);
  const autoJoin = useRef(false);
  const s = g.state;
  const c = g.config;
  const me = g.members.find((m) => sameAddress(m.account, w.account));
  const isOrg = sameAddress(g.organizer, w.account);
  const myCommit = g.commits.find((x) => sameAddress(x.account, w.account));
  const joinReason = joinBlockReason(g, { account: w.account, isMember: !!me, isInvited: acct?.isInvited });

  // "Join" on an Explore card links here with ?action=join: open the dialog once.
  useEffect(() => {
    if (params.get("action") !== "join" || autoJoin.current || !acct || !w.account) return;
    autoJoin.current = true;
    setParams((p) => (p.delete("action"), p), { replace: true });
    if (!joinReason) tx.run(joinTx(g.address, c, s.joinedCount + 1));
  }, [params, acct, w.account, joinReason, tx, g.address, c, s.joinedCount, setParams]);

  let message: React.ReactNode = null;
  const primary: React.ReactNode[] = [];
  const secondary: React.ReactNode[] = [];

  const withdrawable = acct?.withdrawable ?? 0n;
  if (withdrawable > 0n) {
    secondary.push(
      <Button key="withdraw" variant="success" icon={<Banknote className="size-4" />} onClick={() => tx.run(withdrawTx(g.address, withdrawable))}>
        Withdraw {formatUSDC(withdrawable)}
      </Button>,
    );
  }

  if (!w.account) {
    message = "Connect a wallet to join, pay or bid. Anyone can browse.";
    primary.push(
      <Button key="connect" icon={<Wallet className="size-4" />} onClick={() => w.connect()} disabled={w.status === "unavailable"}>
        Connect wallet
      </Button>,
    );
  } else if (s.status === GroupStatus.Open) {
    const missing = c.memberCount - s.joinedCount;
    if (isOrg) {
      message = missing > 0 ? `Waiting for ${missing} more member${missing === 1 ? "" : "s"}. You can start once every seat is filled.` : "Every seat is filled. Start the cycle when you're ready.";
      primary.push(
        <Tooltip key="start" content={missing > 0 ? "All seats must be filled" : "Round 1 starts immediately"}>
          <span tabIndex={missing > 0 ? 0 : -1}>
            <Button icon={<Play className="size-4" />} disabled={missing > 0} onClick={() => tx.run(startTx(g.address))}>
              Start cycle
            </Button>
          </span>
        </Tooltip>,
      );
      if (c.inviteOnly)
        secondary.push(
          <Button key="invite" variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => setInviteOpen(true)}>
            Add invitees
          </Button>,
        );
      secondary.push(
        <Button key="cancel" variant="danger" icon={<XCircle className="size-4" />} onClick={() => tx.run(cancelTx(g.address, s.joinedCount, s.bondRemaining))}>
          Cancel group
        </Button>,
      );
    } else if (me) {
      message = `You're in seat #${me.joinOrder}. ${missing > 0 ? `${missing} seat${missing === 1 ? "" : "s"} left.` : "Waiting for the organizer to start."}`;
      secondary.push(
        <Button key="leave" variant="secondary" icon={<LogOut className="size-4" />} onClick={() => tx.run(leaveTx(g.address, me.collateral))}>
          Leave
        </Button>,
      );
    } else {
      message = joinReason ? joinReason : `Join with a ${formatUSDC(c.collateralAmount)} mUSDC collateral deposit, returned at the end.`;
      primary.push(
        <Button key="join" icon={<UserPlus className="size-4" />} disabled={!!joinReason || !acct} onClick={() => tx.run(joinTx(g.address, c, s.joinedCount + 1))}>
          Join group
        </Button>,
      );
      if (!joinReason && acct && acct.tokenBalance < c.collateralAmount) secondary.push(<FaucetButton key="faucet" size="md" />);
    }
  } else if (s.status === GroupStatus.Active) {
    const final = s.currentRound === s.totalRounds;
    const payWindow = phase === Phase.Contribution || phase === Phase.Grace;
    if (me && payWindow && !me.paidCurrentRound) {
      const late = phase === Phase.Grace;
      const due = acct?.amountDue ?? 0n;
      const credit = me.credit < c.contributionAmount ? me.credit : c.contributionAmount;
      message = (
        <span>
          {late ? "Late" : "Due"}: <strong className="num">{formatUSDC(due)} mUSDC</strong>
          {credit > 0n && <span className="text-muted"> (after {formatUSDC(credit)} credit)</span>} · {late ? "grace ends" : "window ends"} in{" "}
          <Countdown target={late ? s.graceEnd : s.contributionEnd} size="sm" />
        </span>
      );
      primary.push(
        <Button key="pay" icon={<Banknote className="size-4" />} onClick={() => tx.run(contributeTx(g.address, w.account!, due, late, credit, c.latePenalty))} disabled={!acct}>
          {late ? "Pay late" : "Pay contribution"}
        </Button>,
      );
      if (acct && acct.tokenBalance < due) secondary.push(<FaucetButton key="faucet" size="md" />);
    } else if (phase === Phase.AwaitingSettlement) {
      message = "The round is ready. Anyone can settle it: settlement picks the winner, applies penalties and starts the next round.";
      primary.push(
        <Button key="settle" icon={<CheckCircle2 className="size-4" />} onClick={() => tx.run(settleTx(g.address, s.currentRound))}>
          Settle round {s.currentRound}
        </Button>,
      );
    } else if (!final && (phase === Phase.Commit || phase === Phase.Reveal)) {
      const room = `/app/groups/${g.address}/auction`;
      if (phase === Phase.Commit && acct?.eligibleToBid) {
        message = myCommit ? "Your sealed bid is in. You can replace it until the commit window closes." : "The auction is open. Commit a sealed bid to take this round's pot early.";
        primary.push(
          <Button key="bid" icon={<Gavel className="size-4" />} to={room}>
            {myCommit ? "Change bid" : "Commit bid"}
          </Button>,
        );
      } else if (phase === Phase.Reveal && myCommit && !myCommit.revealed) {
        message = "Reveal your bid before the window closes, or you'll be charged the no-reveal penalty.";
        primary.push(
          <Button key="reveal" icon={<Gavel className="size-4" />} to={room}>
            Reveal bid
          </Button>,
        );
      } else {
        message = me?.hasWon ? `You won round ${me.wonRound}. Keep paying each round until the cycle ends.` : "The auction is running.";
        secondary.push(
          <Button key="room" variant="secondary" icon={<Gavel className="size-4" />} to={room}>
            Open auction room
          </Button>,
        );
      }
    } else if (me?.paidCurrentRound) {
      message = (
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="size-4 text-success" /> You've paid round {s.currentRound}.
          {!final && phase !== Phase.Commit && " The auction opens after the grace period."}
        </span>
      );
    } else if (isOrg) {
      message = "You're the organizer. Members pay, bid and settle; you can't intervene, by design.";
    } else if (!me) {
      message = "This cycle is running. You're watching as a visitor.";
    } else {
      message = (
        <span className="flex items-center gap-1.5">
          <Hourglass className="size-4 text-warning" /> The payment window has closed.
        </span>
      );
    }
  } else if (s.status === GroupStatus.Completed) {
    if (me && !me.finalClaimed) {
      const share = !me.defaulted ? g.recoveryShare : 0n;
      const estimate = me.collateral + me.retainedSecurity + me.credit + share;
      message = `The cycle is complete. Claim your collateral, retained security and leftover credit (about ${formatUSDC(estimate)} mUSDC).`;
      primary.push(
        <Button key="claim" icon={<Banknote className="size-4" />} onClick={() => tx.run(claimFinalTx(g.address, estimate))}>
          Make final claim
        </Button>,
      );
    } else if (isOrg && s.bondRemaining > 0n) {
      message = `The cycle is complete. Claim your unused bond (${formatUSDC(s.bondRemaining)} mUSDC).`;
      primary.push(
        <Button key="claim" icon={<Banknote className="size-4" />} onClick={() => tx.run(claimFinalTx(g.address, s.bondRemaining))}>
          Claim bond
        </Button>,
      );
    } else {
      message = withdrawable > 0n ? "Withdraw what's left to your wallet." : "The cycle is complete.";
    }
  } else if (s.status === GroupStatus.Cancelled) {
    message = withdrawable > 0n ? "This group was cancelled. Withdraw your refund." : "This group was cancelled.";
  }

  if (!message && primary.length === 0 && secondary.length === 0) return null;

  return (
    <>
      <motion.div
        layout
        className="glass sticky top-16 z-10 mt-5 flex flex-col gap-3 rounded-card p-4 shadow-raised hairline sm:flex-row sm:items-center sm:justify-between lg:top-4"
        role="region"
        aria-label="Actions"
      >
        <div className="min-w-0 text-sm text-text">{message}</div>
        {(primary.length > 0 || secondary.length > 0) && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {secondary}
            {primary}
          </div>
        )}
      </motion.div>
      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} organizer={g.organizer} onSubmit={(list) => (setInviteOpen(false), tx.run(addInviteesTx(g.address, list)))} />
    </>
  );
}

function InviteModal({ open, onClose, onSubmit, organizer }: { open: boolean; onClose: () => void; onSubmit: (a: string[]) => void; organizer: string }) {
  const [text, setText] = useState("");
  const { addresses, invalid } = parseInvitees(text);
  const self = addresses.includes(organizer.toLowerCase());
  const error = invalid.length ? `Not an address: ${invalid[0]}` : self ? "You can't invite yourself." : addresses.length > 100 ? "At most 100 at a time." : null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add invitees"
      description="Only listed addresses can join this group."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!!error || addresses.length === 0} onClick={() => onSubmit(addresses)}>
            Add {addresses.length || ""}
          </Button>
        </>
      }
    >
      <textarea
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Invitee addresses"
        placeholder={"0x…\n0x…"}
        className="num w-full rounded-control bg-surface-2 px-3.5 py-2.5 text-[13px] hairline outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
      />
      <p className={error ? "mt-2 text-[12.5px] text-danger" : "mt-2 text-[12.5px] text-subtle"}>{error ?? `${addresses.length} valid`}</p>
    </Modal>
  );
}
