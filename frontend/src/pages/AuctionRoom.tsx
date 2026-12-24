import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link, useParams } from "react-router";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, FileUp, Gavel, KeyRound, Lock, ShieldCheck, Unlock, XCircle } from "lucide-react";
import { isAddress, isHexString } from "ethers";
import { HashVisual } from "../components/auction/HashVisual";
import { PayoutBreakdown } from "../components/auction/PayoutBreakdown";
import { WinnerAnnouncement } from "../components/auction/WinnerAnnouncement";
import { AddressChip, Badge, Button, Card, CardHeader, Countdown, EmptyState, ErrorState, InfoTip, Input, Money, Skeleton, TERMS } from "../components/ui";
import { useAccountView, useGroup } from "../data/hooks";
import type { AccountView, GroupDetail } from "../data/types";
import { cn } from "../lib/cn";
import { phaseAt, sameAddress } from "../lib/groups";
import { bpsOf, formatUSDC, parseUSDC, toInputValue } from "../lib/money";
import { GroupStatus, Phase } from "../lib/phase";
import { computeCommitment, downloadRevealKey, loadRevealKey, makeRevealKey, parseRevealKey, randomSalt, saveRevealKey, type RevealKey } from "../lib/revealKeys";
import { commitTx, revealTx, settleTx } from "../web3/actions";
import { useChainNow } from "../web3/clock";
import { useTx } from "../web3/tx";
import { useWallet } from "../web3/wallet";

const ZERO = "0x" + "0".repeat(64);

export function AuctionRoomPage() {
  const { address } = useParams();
  const valid = !!address && isAddress(address);
  const { data: g, error, loading, refresh } = useGroup(valid ? address : undefined);
  if (!valid) return <ErrorState title="Not a valid address" />;
  if (error && !g) return <ErrorState title="Couldn't load this auction" error={error} onRetry={refresh} />;
  if (loading || !g) return <Skeleton className="h-96 w-full" />;
  return <Room g={g} />;
}

function Room({ g }: { g: GroupDetail }) {
  const { account } = useWallet();
  const tx = useTx();
  const acct = useAccountView(g.address, account);
  const now = useChainNow();
  const phase = phaseAt(g, now);
  const s = g.state;
  const final = s.currentRound === s.totalRounds;
  const me = g.members.find((m) => sameAddress(m.account, account));

  // Announce a settlement that happens while the room is open.
  const lastSettled = g.rounds.length;
  const seen = useRef(lastSettled);
  const [announce, setAnnounce] = useState<number | null>(null);
  useEffect(() => {
    if (lastSettled > seen.current) setAnnounce(lastSettled);
    seen.current = lastSettled;
  }, [lastSettled]);

  const bidders = g.members.filter((m) => !m.hasWon && !m.defaulted);
  const eligibleNow = phase >= Phase.Commit && phase <= Phase.AwaitingSettlement ? bidders.filter((m) => m.paidCurrentRound) : bidders;
  const deadline = phase === Phase.Commit ? s.commitEnd : phase === Phase.Reveal ? s.revealEnd : phase === Phase.Contribution || phase === Phase.Grace ? s.graceEnd : null;
  const deadlineLabel = phase === Phase.Commit ? "Commit window closes in" : phase === Phase.Reveal ? "Reveal window closes in" : "Auction opens in";
  const latest = g.rounds[g.rounds.length - 1];

  return (
    <>
      <Link to={`/app/groups/${g.address}`} className="mb-5 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-text">
        <ArrowLeft className="size-4" /> {g.config.name}
      </Link>

      <Card padding="lg" className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute -top-32 left-1/3 size-80 rounded-full bg-primary/12 blur-3xl" />
        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="flex items-center gap-2 text-[13px] font-medium text-primary-soft">
              <Gavel className="size-4" /> Sealed-bid auction
            </p>
            <h1 className="mt-2 text-[30px] font-semibold">
              {s.status === GroupStatus.Active ? `Round ${s.currentRound} of ${s.totalRounds}` : s.status === GroupStatus.Completed ? "Cycle complete" : "Not started"}
            </h1>
            <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3 text-sm">
              <div>
                <dt className="text-[12px] text-subtle">Pot</dt>
                <dd className="mt-0.5 font-semibold">
                  <Money value={s.pot} digits={0} />
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1 text-[12px] text-subtle">
                  Max discount <InfoTip>{TERMS.discount}</InfoTip>
                </dt>
                <dd className="mt-0.5 font-semibold">
                  <Money value={g.maxDiscount} digits={0} />
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-subtle">Eligible bidders</dt>
                <dd className="num mt-0.5 font-semibold">{final ? "—" : eligibleNow.length}</dd>
              </div>
            </dl>
          </div>
          {s.status === GroupStatus.Active && !final && (
            <div className="lg:text-right">
              {deadline ? (
                <>
                  <p className="text-[12px] text-subtle">{deadlineLabel}</p>
                  <Countdown target={deadline} size="xl" className="mt-1 block" />
                </>
              ) : (
                <p className="text-2xl font-semibold text-success">Ready to settle</p>
              )}
              <AuctionTrack phase={phase} className="mt-5 lg:justify-end" />
            </div>
          )}
        </div>
      </Card>

      {s.status !== GroupStatus.Active ? (
        <EmptyState className="mt-6" title={s.status === GroupStatus.Open ? "The cycle hasn't started" : "No auction running"} message={s.status === GroupStatus.Open ? "Auctions begin in round 1 once the organizer starts the group." : "Every round of this group has been settled."} />
      ) : final ? (
        <EmptyState className="mt-6" title="The final round has no auction" message="The one member who hasn't won yet receives this pot at zero discount once the round is settled." />
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <AnimatePresence mode="wait">
              <motion.div key={phase} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
                {phase === Phase.Contribution || phase === Phase.Grace ? (
                  <Card>
                    <CardHeader title="Auction opens after the grace period" subtitle="Only members who've paid this round, haven't won before and haven't defaulted can bid." />
                    {me && !me.paidCurrentRound && (
                      <Button to={`/app/groups/${g.address}?tab=contributions`} variant="secondary">
                        Pay your contribution first
                      </Button>
                    )}
                  </Card>
                ) : phase === Phase.Commit ? (
                  <CommitPanel g={g} acct={acct.data} />
                ) : phase === Phase.Reveal ? (
                  <RevealPanel g={g} acct={acct.data} />
                ) : (
                  <Card glow>
                    <CardHeader title="Reveal window closed" subtitle="Anyone can settle now. Settlement picks the highest revealed discount (ties: earliest commitment), charges non-revealers and starts the next round." />
                    <Button size="lg" icon={<CheckCircle2 className="size-4" />} onClick={() => tx.run(settleTx(g.address, s.currentRound))} disabled={!account}>
                      Settle round {s.currentRound}
                    </Button>
                  </Card>
                )}
              </motion.div>
            </AnimatePresence>
            {latest && (
              <Card className="mt-5">
                <CardHeader
                  title={`Round ${latest.round} result`}
                  subtitle={
                    <span className="flex items-center gap-1.5">
                      Winner <AddressChip address={latest.winner} you={sameAddress(latest.winner, account)} copy={false} />
                    </span>
                  }
                />
                <PayoutBreakdown r={latest} cfg={g.config} winner={g.members.find((m) => sameAddress(m.account, latest.winner))} />
              </Card>
            )}
          </div>
          <Participants g={g} phase={phase} account={account} />
        </div>
      )}

      <WinnerAnnouncement g={g} round={announce} account={account} onClose={() => setAnnounce(null)} />
    </>
  );
}

function AuctionTrack({ phase, className }: { phase: Phase; className?: string }) {
  const steps = [
    { key: Phase.Commit, label: "Commit", icon: Lock },
    { key: Phase.Reveal, label: "Reveal", icon: Unlock },
    { key: Phase.AwaitingSettlement, label: "Settle", icon: CheckCircle2 },
  ];
  const idx = phase < Phase.Commit ? -1 : steps.findIndex((x) => x.key === phase);
  return (
    <ol className={cn("flex items-center gap-2", className)} aria-label="Auction progress">
      {steps.map((st, i) => {
        const Icon = st.icon;
        const active = i === idx;
        const done = i < idx;
        return (
          <li key={st.label} className="flex items-center gap-2">
            <span className={cn("relative flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium", done ? "text-success" : active ? "text-white" : "text-subtle")}>
              {active && <motion.span layoutId="auction-track" className="absolute inset-0 rounded-full bg-primary-strong shadow-glow" transition={{ type: "spring", stiffness: 300, damping: 30 }} />}
              {!active && <span className={cn("absolute inset-0 rounded-full", done ? "bg-success/12" : "bg-surface-2")} />}
              <Icon className="relative size-3.5" />
              <span className="relative">{st.label}</span>
            </span>
            {i < steps.length - 1 && <span className={cn("h-px w-4", done ? "bg-success/50" : "bg-line-strong")} />}
          </li>
        );
      })}
    </ol>
  );
}

function Participants({ g, phase, account }: { g: GroupDetail; phase: Phase; account: string | null }) {
  const commits = new Map(g.commits.map((c) => [c.account.toLowerCase(), c]));
  const list = g.members.filter((m) => !m.hasWon);
  return (
    <Card>
      <CardHeader title="Bidders" subtitle="Addresses and order only. Amounts stay sealed." />
      <ul className="space-y-2.5">
        {list.map((m) => {
          const c = commits.get(m.account.toLowerCase());
          const status = m.defaulted ? { t: "Defaulted", tone: "danger" as const } : !m.paidCurrentRound && phase >= Phase.Commit ? { t: "Unpaid", tone: "neutral" as const } : c?.revealed ? { t: "Revealed", tone: "success" as const } : c ? { t: `Sealed #${g.commits.indexOf(c) + 1}`, tone: "primary" as const } : { t: phase >= Phase.Commit ? "No bid" : "Waiting", tone: "neutral" as const };
          return (
            <li key={m.account} className="flex items-center justify-between gap-2">
              <AddressChip address={m.account} you={sameAddress(m.account, account)} copy={false} />
              <Badge tone={status.tone}>{status.t}</Badge>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-[12px] text-subtle">Members who already won can't bid again. Each member wins exactly once.</p>
    </Card>
  );
}

/* ───────────────────────── Commit ───────────────────────── */

function CommitPanel({ g, acct }: { g: GroupDetail; acct: AccountView | undefined }) {
  const { account } = useWallet();
  const tx = useTx();
  const s = g.state;
  const me = g.members.find((m) => sameAddress(m.account, account));
  const onChain = acct?.commitment && acct.commitment !== ZERO ? acct.commitment : null;
  const stored = account ? loadRevealKey(g.address, s.currentRound, account) : null;
  const storedMatches = !!stored && !!onChain && stored.commitment === onChain;
  const [raw, setRaw] = useState("");
  const [key, setKey] = useState<RevealKey | null>(null);
  const [done, setDone] = useState(false);
  const [editing, setEditing] = useState(false);

  const discount = parseUSDC(raw);
  const error = raw === "" ? null : discount === null ? "Enter a valid amount." : discount > g.maxDiscount ? `Above the maximum of ${formatUSDC(g.maxDiscount)} mUSDC.` : null;
  const preview = useMemo(() => {
    if (discount === null || error) return null;
    const gross = s.pot - discount;
    const retained = bpsOf(gross, g.config.winnerRetentionBps);
    const commission = bpsOf(discount, g.config.commissionBps);
    return { gross, retained, claimable: gross - retained, dividend: (discount - commission) / BigInt(g.config.memberCount) };
  }, [discount, error, s.pot, g.config]);

  if (!account) return <Card><CardHeader title="Connect your wallet to bid" /></Card>;
  if (!me) return <Card><CardHeader title="You're watching" subtitle="Only members of this group can bid." /></Card>;
  if (me.hasWon) return <Card><CardHeader title={`You won round ${me.wonRound}`} subtitle="Each member wins exactly once, so you can't bid again. Keep paying each round." /></Card>;
  if (me.defaulted) return <Card><CardHeader title="You can't bid" subtitle="A missed payment is a permanent default for this cycle. You can (and should) still pay each round." /></Card>;
  if (!me.paidCurrentRound) return <Card><CardHeader title="You didn't pay this round" subtitle="Only members who paid this round's contribution can bid." /></Card>;

  if (done || (onChain && !editing)) {
    return (
      <Card glow>
        <div className="flex items-start gap-4">
          <div className="grid size-11 shrink-0 place-items-center rounded-full bg-success/15 text-success ring-1 ring-success/40">
            <ShieldCheck className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold">Your bid is sealed</h3>
            <p className="mt-1 text-sm text-muted">Only the hash is on-chain. Reveal it in the next phase with your reveal key.</p>
            <p className={cn("mt-3 flex items-center gap-1.5 text-[13px]", storedMatches || done ? "text-success" : "text-warning")}>
              <KeyRound className="size-4" />
              {storedMatches || done ? "Reveal key saved on this device and downloaded." : "No matching reveal key on this device. Make sure you have the downloaded file."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {(stored || key) && (
                <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} onClick={() => downloadRevealKey((key ?? stored)!)}>
                  Download key again
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => (setEditing(true), setDone(false), setKey(null), setRaw(""))}>
                Change bid
              </Button>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  const seal = () => {
    if (discount === null || error) return;
    const k = makeRevealKey({ group: g.address, round: s.currentRound, account, discount, salt: randomSalt() });
    saveRevealKey(k);
    downloadRevealKey(k);
    setKey(k);
  };
  const submit = async () => {
    if (!key) return;
    const ok = await tx.run(commitTx(g.address, key.commitment, s.currentRound));
    if (ok) {
      setDone(true);
      setEditing(false);
    }
  };

  return (
    <Card>
      <CardHeader title={editing ? "Replace your sealed bid" : "Place a sealed bid"} subtitle="Bid the discount you'd give up to take this pot now. Highest discount wins." />
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <Input
            label="Your discount"
            inputMode="decimal"
            placeholder="0.00"
            value={raw}
            onChange={(e) => (setRaw(e.target.value), setKey(null))}
            trailing="mUSDC"
            error={error}
            hint={`Between 0 and ${formatUSDC(g.maxDiscount)} mUSDC`}
            disabled={!!key}
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {[0n, g.maxDiscount / 4n, g.maxDiscount / 2n, g.maxDiscount].map((v, i) => (
              <button
                key={i}
                type="button"
                disabled={!!key}
                onClick={() => setRaw(toInputValue(v))}
                className="rounded-lg bg-surface-2 px-2.5 py-1 text-[12px] text-muted hairline transition-colors hover:text-text disabled:opacity-40"
              >
                {i === 3 ? "Max" : formatUSDC(v, { digits: 0 })}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-control bg-surface-2/50 p-4 hairline">
          <p className="text-[12px] text-subtle">If you win with this bid</p>
          {preview ? (
            <dl className="mt-2 space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Gross payout</dt><dd className="num font-semibold">{formatUSDC(preview.gross)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Held as security</dt><dd className="num text-subtle">−{formatUSDC(preview.retained)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">You can withdraw now</dt><dd className="num font-semibold text-success">{formatUSDC(preview.claimable)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1.5"><dt className="text-muted">Every member's dividend</dt><dd className="num">{formatUSDC(preview.dividend)}</dd></div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-muted">Enter a discount to see what you'd receive.</p>
          )}
          <p className="mt-2 text-[11.5px] text-subtle">Assumes everyone pays this round in full.</p>
        </div>
      </div>

      {key && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="mt-5">
          <p className="mb-2 text-[12px] text-subtle">Commitment, computed on your device</p>
          <HashVisual hash={key.commitment} />
        </motion.div>
      )}

      <div className="mt-5 flex items-start gap-3 rounded-control border border-warning/30 bg-warning/8 p-3.5 text-[13px]">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
        <p>
          Your reveal key is the only way to reveal this bid. It's saved in this browser and downloaded as a file. If you lose both, you can't reveal and{" "}
          <strong className="num">{formatUSDC(g.config.noRevealPenalty)} mUSDC</strong> is taken from your collateral.
        </p>
      </div>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
        {editing && (
          <Button variant="ghost" onClick={() => (setEditing(false), setKey(null), setRaw(""))}>
            Keep current bid
          </Button>
        )}
        {!key ? (
          <Button icon={<Download className="size-4" />} disabled={discount === null || !!error} onClick={seal}>
            Seal bid & download reveal key
          </Button>
        ) : (
          <>
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => downloadRevealKey(key)}>
              Download again
            </Button>
            <Button icon={<Lock className="size-4" />} onClick={submit}>
              Submit commitment
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

/* ───────────────────────── Reveal ───────────────────────── */

function RevealPanel({ g, acct }: { g: GroupDetail; acct: AccountView | undefined }) {
  const { account } = useWallet();
  const tx = useTx();
  const s = g.state;
  const onChain = acct?.commitment && acct.commitment !== ZERO ? acct.commitment : null;
  const mine = g.commits.find((c) => sameAddress(c.account, account));
  const [discountRaw, setDiscountRaw] = useState("");
  const [salt, setSalt] = useState("");
  const [source, setSource] = useState<"device" | "file" | "manual" | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    if (!account || source) return;
    const k = loadRevealKey(g.address, s.currentRound, account);
    if (k) {
      setDiscountRaw(toInputValue(BigInt(k.discount)));
      setSalt(k.salt);
      setSource("device");
    }
  }, [account, g.address, s.currentRound, source]);

  if (!account) return <Card><CardHeader title="Connect your wallet to reveal" /></Card>;
  if (!onChain || !mine) return <Card><CardHeader title="You didn't commit a bid this round" subtitle="Watch the reveals come in; anyone can settle when the window closes." /></Card>;
  if (mine.revealed) {
    return (
      <Card glow>
        <CardHeader title="Your bid is revealed" subtitle={`Discount ${formatUSDC(mine.discount ?? 0n)} mUSDC. The highest revealed bid wins at settlement.`} action={<CheckCircle2 className="size-6 text-success" />} />
      </Card>
    );
  }

  const discount = parseUSDC(discountRaw);
  const saltOk = isHexString(salt, 32);
  const computed = discount !== null && saltOk ? computeCommitment(discount, salt, account, g.address, s.currentRound) : null;
  const matches = computed !== null && computed === onChain;
  const tooHigh = discount !== null && discount > g.maxDiscount;

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const k = parseRevealKey(await file.text());
    if (!k) return setFileError("That isn't a ChitChain reveal key.");
    if (!sameAddress(k.group, g.address) || k.round !== s.currentRound) return setFileError(`This key is for ${sameAddress(k.group, g.address) ? `round ${k.round}` : "another group"}.`);
    if (!sameAddress(k.account, account)) return setFileError("This key belongs to a different wallet.");
    setDiscountRaw(toInputValue(BigInt(k.discount)));
    setSalt(k.salt);
    setSource("file");
  };

  return (
    <Card>
      <CardHeader title="Reveal your bid" subtitle="Your discount and secret are checked against your on-chain commitment before anything is sent." />
      {source === "device" && (
        <p className="mb-4 flex items-center gap-1.5 text-[13px] text-success">
          <KeyRound className="size-4" /> Filled in from the reveal key saved on this device.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Input label="Discount" inputMode="decimal" value={discountRaw} onChange={(e) => (setDiscountRaw(e.target.value), setSource("manual"))} trailing="mUSDC" />
        <Input label="Secret (salt)" value={salt} onChange={(e) => (setSalt(e.target.value.trim()), setSource("manual"))} placeholder="0x… (64 hex characters)" className="num" />
      </div>
      <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-control bg-surface-2 px-3.5 py-2 text-[13px] font-medium text-muted hairline transition-colors hover:text-text">
        <FileUp className="size-4" /> Upload reveal key file
        <input type="file" accept="application/json,.json" className="sr-only" onChange={onFile} data-testid="reveal-key-upload" />
      </label>
      {fileError && <p className="mt-2 text-[12.5px] text-danger">{fileError}</p>}

      <div className={cn("mt-5 flex items-center gap-2 rounded-control p-3.5 text-[13px] hairline", matches ? "border-success/40 bg-success/8" : computed ? "border-danger/40 bg-danger/8" : "bg-surface-2/50")}>
        {matches ? <CheckCircle2 className="size-4 text-success" /> : computed ? <XCircle className="size-4 text-danger" /> : <KeyRound className="size-4 text-subtle" />}
        <span>
          {matches
            ? "Matches your on-chain commitment."
            : computed
              ? "Doesn't match your commitment. Check the amount and secret, or upload your reveal key."
              : "Enter your discount and secret, or upload your reveal key."}
        </span>
      </div>
      {matches && tooHigh && <p className="mt-2 text-[12.5px] text-danger">This bid is above the maximum discount, so the contract will reject the reveal.</p>}

      <div className="mt-5 flex justify-end">
        <Button icon={<Unlock className="size-4" />} disabled={!matches || tooHigh} onClick={() => tx.run(revealTx(g.address, discount!, salt))}>
          Reveal bid
        </Button>
      </div>
    </Card>
  );
}
