import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Coins, Layers, Timer, Users } from "lucide-react";
import { isAddress } from "ethers";
import { ActionBar } from "../components/groups/ActionBar";
import { ActivityTable } from "../components/groups/ActivityTable";
import { CollateralTab } from "../components/groups/CollateralTab";
import { ContributionPanel } from "../components/groups/ContributionPanel";
import { PayoutsTab } from "../components/groups/PayoutsTab";
import { MembersTable } from "../components/groups/MembersTable";
import { PhaseBadge, StatusBadge, VisibilityBadge } from "../components/groups/PhaseBadge";
import { RoundTimeline } from "../components/groups/RoundTimeline";
import { RulesPanel } from "../components/groups/RulesPanel";
import {
  AddressChip,
  Badge,
  Card,
  CardHeader,
  Countdown,
  DataTable,
  EmptyState,
  ErrorState,
  InfoTip,
  Money,
  ProgressBar,
  Skeleton,
  Tabs,
  TERMS,
  type Column,
} from "../components/ui";
import { useAccountView, useGroup, useGroupEvents } from "../data/hooks";
import type { GroupDetail, RoundResult } from "../data/types";
import { toActivity } from "../lib/events";
import { groupProgress, phaseAt, sameAddress } from "../lib/groups";
import { GroupStatus, PHASE_LABEL, Phase } from "../lib/phase";
import { useChainNow } from "../web3/clock";
import { useWallet } from "../web3/wallet";

type TabKey = "overview" | "members" | "auctions" | "contributions" | "payouts" | "collateral" | "transactions" | "rules";

export function GroupDetailsPage() {
  const { address } = useParams();
  const valid = !!address && isAddress(address);
  const { data: g, error, loading, refresh } = useGroup(valid ? address : undefined);
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as TabKey) || "overview";
  const setTab = (t: TabKey) => setParams((p) => (p.set("tab", t), p), { replace: true });

  if (!valid) return <ErrorState title="Not a valid address" error="Check the link and try again." />;
  if (error && !g) return <ErrorState title="Couldn't load this group" error={error} onRetry={refresh} />;
  if (loading || !g) return <DetailsSkeleton />;
  return <Details g={g} tab={tab} setTab={setTab} />;
}

function Details({ g, tab, setTab }: { g: GroupDetail; tab: TabKey; setTab: (t: TabKey) => void }) {
  const { account } = useWallet();
  const now = useChainNow();
  const phase = phaseAt(g, now);
  const acct = useAccountView(g.address, account);
  const events = useGroupEvents(g.address, g.startBlock);
  const activity = useMemo(() => (events.data ?? []).map(toActivity).filter((x): x is NonNullable<typeof x> => !!x).reverse(), [events.data]);
  const contributions = useMemo(() => activity.filter((a) => a.category === "Contributions"), [activity]);
  const { config: c, state: s } = g;
  const me = g.members.find((m) => sameAddress(m.account, account));

  return (
    <>
      <Link to="/app/explore" className="mb-5 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-text">
        <ArrowLeft className="size-4" /> All groups
      </Link>

      {/* Header */}
      <Card padding="lg" className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={s.status} />
              {s.status === GroupStatus.Active && <PhaseBadge phase={phase} />}
              <VisibilityBadge inviteOnly={c.inviteOnly} />
            </div>
            <h1 className="mt-3 text-[28px] leading-tight font-semibold sm:text-[32px]">{c.name}</h1>
            {c.description && <p className="mt-2 max-w-2xl text-[15px] text-muted">{c.description}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-subtle">
              <span className="flex items-center gap-1.5">
                Contract <AddressChip address={g.address} avatar={false} />
              </span>
              <span className="flex items-center gap-1.5">
                Organizer <AddressChip address={g.organizer} you={sameAddress(g.organizer, account)} />
              </span>
            </div>
          </div>
          <AccountSummary g={g} meJoinOrder={me?.joinOrder} amountDue={acct.data?.amountDue} withdrawable={acct.data?.withdrawable} isOrganizer={sameAddress(g.organizer, account)} />
        </div>
        <dl className="relative mt-7 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat icon={<Coins className="size-4" />} label="Contribution">
            <Money value={c.contributionAmount} digits={0} />
          </Stat>
          <Stat icon={<Layers className="size-4" />} label="Pot per round" help={TERMS.pot}>
            <Money value={s.pot} digits={0} />
          </Stat>
          <Stat icon={<Users className="size-4" />} label="Members">
            <span className="num">
              {s.joinedCount} / {c.memberCount}
            </span>
          </Stat>
          <Stat icon={<Timer className="size-4" />} label="Round">
            <span className="num">{s.status === GroupStatus.Open ? "Not started" : `${Math.min(s.currentRound, s.totalRounds)} / ${s.totalRounds}`}</span>
          </Stat>
        </dl>
        <div className="relative mt-6">
          <div className="mb-2 flex justify-between text-[12px] text-subtle">
            <span>{s.status === GroupStatus.Open ? "Seats filled" : "Cycle progress"}</span>
            <span className="num">{Math.round(groupProgress(g) * 100)}%</span>
          </div>
          <ProgressBar value={groupProgress(g)} tone={s.status === GroupStatus.Open ? "info" : "primary"} label="Progress" />
        </div>
      </Card>

      <ActionBar g={g} acct={acct.data} phase={phase} />

      {/* Round journey */}
      {s.status !== GroupStatus.Cancelled && (
        <section className="mt-8">
          <h2 className="mb-3 text-[15px] font-semibold">Round timeline</h2>
          <RoundTimeline group={g} phase={phase} account={account} />
        </section>
      )}

      <Tabs<TabKey>
        className="mt-8"
        value={tab}
        onChange={setTab}
        items={[
          { key: "overview", label: "Overview" },
          { key: "members", label: "Members", count: g.members.length },
          { key: "auctions", label: "Auctions", count: g.rounds.length },
          { key: "contributions", label: "Contributions" },
          { key: "payouts", label: "Payouts" },
          { key: "collateral", label: "Collateral" },
          { key: "transactions", label: "Transactions" },
          { key: "rules", label: "Rules" },
        ]}
      />
      <div className="mt-6" role="tabpanel">
        {tab === "overview" && <Overview g={g} phase={phase} />}
        {tab === "members" && <MembersTable group={g} phase={phase} account={account} />}
        {tab === "auctions" && <AuctionResults g={g} account={account} />}
        {tab === "contributions" && (
          <>
            <ContributionPanel g={g} acct={acct.data} phase={phase} />
            <h3 className="mb-3 text-[15px] font-semibold">Contribution history</h3>
            <ActivityTable rows={contributions} loading={events.loading} account={account} emptyTitle="No contributions yet" />
          </>
        )}
        {tab === "payouts" && <PayoutsTab g={g} acct={acct.data} events={events.data} />}
        {tab === "collateral" && <CollateralTab g={g} events={events.data} phase={phase} />}
        {tab === "transactions" && (
          <>
            {events.error && !events.data && <ErrorState title="Couldn't load history" error={events.error} onRetry={events.refresh} className="mb-4" />}
            <ActivityTable rows={activity} loading={events.loading} account={account} />
          </>
        )}
        {tab === "rules" && <RulesPanel group={g} />}
      </div>
    </>
  );
}

function Stat({ icon, label, help, children }: { icon: React.ReactNode; label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-control bg-surface-2/60 p-3.5 hairline">
      <dt className="flex items-center gap-1.5 text-[12px] text-subtle">
        <span className="text-primary-soft">{icon}</span>
        {label}
        {help && <InfoTip>{help}</InfoTip>}
      </dt>
      <dd className="mt-1.5 text-[17px] font-semibold">{children}</dd>
    </div>
  );
}

/** The connected account's position in this group (actions arrive in Phase 5). */
function AccountSummary({
  g,
  meJoinOrder,
  amountDue,
  withdrawable,
  isOrganizer,
}: {
  g: GroupDetail;
  meJoinOrder?: number;
  amountDue?: bigint;
  withdrawable?: bigint;
  isOrganizer: boolean;
}) {
  const { account } = useWallet();
  if (!account) return null;
  const role = isOrganizer ? "Organizer" : meJoinOrder ? `Member #${meJoinOrder}` : "Not a member";
  return (
    <div className="w-full shrink-0 rounded-card bg-surface-2/70 p-4 hairline lg:w-64">
      <p className="text-[12px] text-subtle">You</p>
      <p className="mt-0.5 font-semibold">{role}</p>
      <dl className="mt-3 space-y-1.5 text-[13px]">
        {meJoinOrder !== undefined && g.state.status === GroupStatus.Active && (
          <div className="flex justify-between">
            <dt className="text-muted">Due now</dt>
            <dd>{amountDue === undefined ? <Skeleton className="h-4 w-16" /> : <Money value={amountDue} />}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt className="text-muted">Withdrawable</dt>
          <dd>{withdrawable === undefined ? <Skeleton className="h-4 w-16" /> : <Money value={withdrawable} />}</dd>
        </div>
      </dl>
    </div>
  );
}

function Overview({ g, phase }: { g: GroupDetail; phase: Phase }) {
  const s = g.state;
  const final = s.currentRound === s.totalRounds;
  const deadline =
    phase === Phase.Contribution ? s.contributionEnd : phase === Phase.Grace ? s.graceEnd : phase === Phase.Commit ? s.commitEnd : phase === Phase.Reveal ? s.revealEnd : null;
  const paid = g.members.filter((m) => m.paidCurrentRound).length;

  if (s.status === GroupStatus.Open) {
    return (
      <EmptyState
        title={`Recruiting: ${s.joinedCount} of ${g.config.memberCount} seats filled`}
        message="Round 1 starts when the organizer presses Start after every seat is taken. Members deposit collateral when they join."
      />
    );
  }
  if (s.status === GroupStatus.Cancelled) {
    return <EmptyState title="This group was cancelled" message="Every member's collateral and the organizer's bond were refunded to their withdrawable balance." />;
  }
  if (s.status === GroupStatus.Completed) {
    return <EmptyState title="Cycle complete" message="Every member has won once. Members can make their final claim to collect collateral, retained security and any leftover credit." />;
  }

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title={`Round ${s.currentRound}${final ? " (final)" : ""}`} subtitle={PHASE_LABEL[phase]} action={<PhaseBadge phase={phase} />} />
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[12px] text-subtle">{deadline ? `${PHASE_LABEL[phase]} ends in` : "Status"}</p>
            {deadline ? <Countdown target={deadline} size="xl" className="mt-1 block" /> : <p className="mt-1 text-xl font-semibold text-success">Anyone can settle this round</p>}
          </div>
          <PhaseTrack phase={phase} final={final} />
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <MiniStat label="Paid this round" value={<span className="num">{paid} / {g.members.length}</span>} />
          <MiniStat label="Collected" value={<Money value={s.roundFunds} digits={0} />} />
          <MiniStat label="Penalties this round" value={<Money value={s.penaltiesPool} digits={0} />} />
        </div>
      </Card>
      <Card>
        <CardHeader
          title="Sealed bids"
          subtitle={final ? "No auction in the final round" : "Who has committed, never how much"}
          action={!final && <Link to={`/app/groups/${g.address}/auction`} className="text-[13px] font-medium text-primary-soft hover:underline">Auction room</Link>}
        />
        {final ? (
          <p className="text-[13px] text-muted">The one member who hasn't won receives this pot at zero discount.</p>
        ) : g.commits.length === 0 ? (
          <p className="text-[13px] text-muted">No commitments yet.</p>
        ) : (
          <ol className="space-y-2">
            {g.commits.map((cm, i) => (
              <li key={cm.account} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                  <span className="num w-5 text-[12px] text-subtle">{i + 1}.</span>
                  <AddressChip address={cm.account} copy={false} />
                </span>
                <Badge tone={cm.revealed ? "success" : "primary"}>{cm.revealed ? "Revealed" : "Sealed"}</Badge>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-control bg-surface-2/60 px-3.5 py-3 hairline">
      <p className="text-[12px] text-subtle">{label}</p>
      <p className="mt-1 font-semibold">{value}</p>
    </div>
  );
}

function PhaseTrack({ phase, final }: { phase: Phase; final: boolean }) {
  const steps = final ? [Phase.Contribution, Phase.Grace, Phase.AwaitingSettlement] : [Phase.Contribution, Phase.Grace, Phase.Commit, Phase.Reveal, Phase.AwaitingSettlement];
  const labels: Partial<Record<Phase, string>> = { [Phase.Contribution]: "Pay", [Phase.Grace]: "Grace", [Phase.Commit]: "Commit", [Phase.Reveal]: "Reveal", [Phase.AwaitingSettlement]: "Settle" };
  const idx = steps.indexOf(phase);
  return (
    <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-2" aria-label="Round phases">
      {steps.map((p, i) => (
        <li key={p} className="flex items-center gap-1.5">
          <span
            className={
              i < idx
                ? "rounded-full bg-success/15 px-2.5 py-1 text-[11.5px] font-medium text-success"
                : i === idx
                  ? "rounded-full bg-primary-strong px-2.5 py-1 text-[11.5px] font-medium text-white"
                  : "rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] font-medium text-subtle"
            }
          >
            {labels[p]}
          </span>
          {i < steps.length - 1 && <span className="h-px w-2.5 bg-line-strong" />}
        </li>
      ))}
    </ol>
  );
}

function AuctionResults({ g, account }: { g: GroupDetail; account: string | null }) {
  const cols: Column<RoundResult>[] = [
    { key: "round", header: "Round", cell: (r) => <span className="num">{r.round}</span> },
    { key: "winner", header: "Winner", cell: (r) => <AddressChip address={r.winner} you={sameAddress(r.winner, account)} copy={false} /> },
    { key: "discount", header: "Discount", align: "right", cell: (r) => <Money value={r.discount} unit={false} /> },
    { key: "commission", header: "Commission", align: "right", hideOnMobile: true, cell: (r) => <Money value={r.commission} unit={false} /> },
    { key: "dividend", header: "Dividend / member", align: "right", cell: (r) => <Money value={r.dividendPerMember} unit={false} /> },
    { key: "gross", header: "Gross payout", align: "right", cell: (r) => <Money value={r.grossPayout} unit={false} /> },
    { key: "retained", header: "Retained", align: "right", hideOnMobile: true, cell: (r) => <Money value={r.retained} unit={false} /> },
    {
      key: "shortfall",
      header: "Shortfall",
      align: "right",
      hideOnMobile: true,
      cell: (r) => (r.shortfall > 0n ? <Money value={r.shortfall} unit={false} className="text-danger" /> : <span className="num text-subtle">0.00</span>),
    },
  ];
  return <DataTable columns={cols} rows={g.rounds} rowKey={(r) => String(r.round)} empty={<EmptyState title="No rounds settled yet" message="Each round's result appears here once someone settles it." />} />;
}

function DetailsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading group">
      <Skeleton className="mb-5 h-4 w-24" />
      <div className="rounded-card bg-surface p-8 hairline">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="mt-4 h-8 w-2/3" />
        <Skeleton className="mt-3 h-4 w-1/2" />
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      </div>
      <div className="mt-8 flex gap-3">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-44" />
        ))}
      </div>
    </div>
  );
}
