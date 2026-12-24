import { useMemo } from "react";
import { Link } from "react-router";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { Activity, CalendarClock, Coins, Gavel, HandCoins, Lock, PiggyBank, Sparkles, Wallet } from "lucide-react";
import { PhaseBadge } from "../components/groups/PhaseBadge";
import { AddressChip, Badge, Button, Card, CardHeader, Countdown, EmptyState, ErrorState, Money, ProgressBar, Skeleton, StatCard, TERMS } from "../components/ui";
import { TARGET_CHAIN } from "../config/chains";
import { useGroups, useGroupsWithEvents, usePortfolio } from "../data/hooks";
import { groupProgress, phaseAt, sameAddress } from "../lib/groups";
import { formatUSDC } from "../lib/money";
import { GroupStatus, PHASE_LABEL, Phase } from "../lib/phase";
import { feed, groupHealth, portfolioStats, timeAgo, type FeedRow, type PortfolioGroup } from "../lib/portfolio";
import { formatDateTime, greeting } from "../lib/time";
import { useChainNow } from "../web3/clock";
import { useWallet } from "../web3/wallet";

export function OverviewPage() {
  const w = useWallet();
  const portfolio = usePortfolio(w.account);
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-muted">{today}</p>
          <h1 className="mt-1 text-2xl font-semibold sm:text-[28px]">{greeting()}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {w.account && <AddressChip address={w.account} />}
          <Badge tone={w.wrongNetwork ? "danger" : "success"} dot>
            {w.wrongNetwork ? "Wrong network" : TARGET_CHAIN.name}
          </Badge>
        </div>
      </div>
      {!w.account ? <Visitor /> : portfolio.error && !portfolio.data ? <ErrorState error={portfolio.error} onRetry={portfolio.refresh} /> : <Dashboard groups={portfolio.data} account={w.account} />}
    </>
  );
}

function Dashboard({ groups, account }: { groups: PortfolioGroup[] | undefined; account: string }) {
  const now = useChainNow(5000);
  const stats = useMemo(() => (groups ? portfolioStats(groups, account) : null), [groups, account]);
  const rows = useMemo(() => (groups ? feed(groups, 10) : undefined), [groups]);

  if (groups && groups.length === 0) {
    return (
      <EmptyState
        icon={<PiggyBank className="size-5" />}
        title="You're not in any group yet"
        message="Join an open chit fund or start your own. Your contributions, payouts and dividends will show up here."
        action={
          <div className="flex gap-2">
            <Button to="/app/explore">Explore groups</Button>
            <Button variant="secondary" to="/app/create">
              Create a group
            </Button>
          </div>
        }
      />
    );
  }

  const active = (groups ?? []).filter((g) => g.detail.state.status !== GroupStatus.Cancelled && g.detail.state.status !== GroupStatus.Completed);
  const deadlines = active
    .flatMap((g) => {
      const d = nextDeadline(g, now);
      return d ? [{ ...d, g }] : [];
    })
    .sort((a, b) => a.at - b.at);
  const auctions = active.filter((g) => g.member && !g.member.hasWon && g.detail.state.status === GroupStatus.Active && g.detail.state.currentRound < g.detail.state.totalRounds);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats ? (
          <>
            <StatCard label="Total Contributed" amount={stats.totalContributed} icon={<Coins className="size-4" />} hint="All contributions you've paid, incl. late penalties" />
            <StatCard label="Payouts Received" amount={stats.payoutsReceived} icon={<HandCoins className="size-4" />} tone="success" hint="Winning payouts credited to you" />
            <StatCard label="Dividends Earned" amount={stats.dividendsEarned} icon={<Sparkles className="size-4" />} tone="info" help={TERMS.dividend} hint="Your share of every settled round" />
            <StatCard label="Locked Collateral" amount={stats.lockedCollateral} icon={<Lock className="size-4" />} tone="warning" help={TERMS.collateral} hint="Incl. retained winner security" />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[118px]" />)
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Contributions over time" subtitle="Cumulative, across all your groups" />
          {!stats ? <Skeleton className="h-56" /> : stats.series.length === 0 ? <p className="py-16 text-center text-sm text-muted">Your first contribution will start this chart.</p> : <ContributionChart series={stats.series} />}
        </Card>
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><CalendarClock className="size-4 text-primary-soft" /> Upcoming deadlines</span>} />
          {!groups ? (
            <Skeleton className="h-40" />
          ) : deadlines.length === 0 ? (
            <p className="text-[13px] text-muted">Nothing due right now.</p>
          ) : (
            <ul className="space-y-3">
              {deadlines.slice(0, 5).map((d) => (
                <li key={d.g.detail.address}>
                  <Link to={d.href} className="flex items-center justify-between gap-3 rounded-control p-2 -m-2 transition-colors hover:bg-surface-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{d.label}</span>
                      <span className="block truncate text-[12px] text-subtle">{d.g.detail.config.name}</span>
                    </span>
                    {d.at > now ? <Countdown target={d.at} size="sm" className={d.urgent ? "text-warning" : "text-muted"} /> : <Badge tone="success">Now</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Your groups" subtitle="Health and progress" action={<Link to="/app/my-groups" className="text-[13px] font-medium text-primary-soft hover:underline">All</Link>} />
          {!groups ? (
            <Skeleton className="h-40" />
          ) : (
            <ul className="divide-y divide-line">
              {groups.map((g) => (
                <GroupRow key={g.detail.address} g={g} now={now} />
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Gavel className="size-4 text-primary-soft" /> Upcoming auctions</span>} />
          {!groups ? (
            <Skeleton className="h-32" />
          ) : auctions.length === 0 ? (
            <p className="text-[13px] text-muted">No auctions you can bid in.</p>
          ) : (
            <ul className="space-y-3">
              {auctions.map((g) => {
                const s = g.detail.state;
                const phase = phaseAt(g.detail, now);
                const live = phase === Phase.Commit || phase === Phase.Reveal;
                return (
                  <li key={g.detail.address}>
                    <Link to={`/app/groups/${g.detail.address}/auction`} className="-m-2 flex items-center justify-between gap-3 rounded-control p-2 transition-colors hover:bg-surface-2">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{g.detail.config.name}</span>
                        <span className="block text-[12px] text-subtle">
                          Round {s.currentRound} · pot <span className="num">{formatUSDC(s.pot, { digits: 0 })}</span>
                        </span>
                      </span>
                      {live ? <Badge tone="primary" dot pulse>{PHASE_LABEL[phase]}</Badge> : phase < Phase.Commit ? <span className="text-[12px] text-muted">opens in <Countdown target={s.graceEnd} size="sm" /></span> : <Badge tone="success">Settle</Badge>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title={<span className="flex items-center gap-2"><Activity className="size-4 text-success" /> Live blockchain activity</span>} subtitle="Recent events in your groups, straight from the contracts" action={<Link to="/app/transactions" className="text-[13px] font-medium text-primary-soft hover:underline">Explorer</Link>} />
        <Feed rows={rows} account={account} now={now} />
      </Card>
    </div>
  );
}

function nextDeadline(g: PortfolioGroup, now: number): { label: string; at: number; href: string; urgent: boolean } | null {
  const d = g.detail;
  const s = d.state;
  if (s.status !== GroupStatus.Active) return null;
  const phase = phaseAt(d, now);
  const base = `/app/groups/${d.address}`;
  const m = g.member;
  if (m && !m.paidCurrentRound && phase === Phase.Contribution) return { label: "Contribution due", at: s.contributionEnd, href: `${base}?tab=contributions`, urgent: true };
  if (m && !m.paidCurrentRound && phase === Phase.Grace) return { label: "Late payment closes", at: s.graceEnd, href: `${base}?tab=contributions`, urgent: true };
  const myCommit = d.commits.find((c) => sameAddress(c.account, m?.account));
  if (m && phase === Phase.Commit && !m.hasWon && !m.defaulted && m.paidCurrentRound) return { label: myCommit ? "Commit window closes" : "Commit your bid", at: s.commitEnd, href: `${base}/auction`, urgent: !myCommit };
  if (myCommit && !myCommit.revealed && phase === Phase.Reveal) return { label: "Reveal your bid", at: s.revealEnd, href: `${base}/auction`, urgent: true };
  if (phase === Phase.AwaitingSettlement) return { label: `Round ${s.currentRound} ready to settle`, at: now, href: base, urgent: false };
  const at = phase === Phase.Contribution ? s.contributionEnd : phase === Phase.Grace ? s.graceEnd : phase === Phase.Commit ? s.commitEnd : s.revealEnd;
  return { label: `${PHASE_LABEL[phase]} ends`, at, href: base, urgent: false };
}

function GroupRow({ g, now }: { g: PortfolioGroup; now: number }) {
  const d = g.detail;
  const h = groupHealth(d);
  const phase = phaseAt(d, now);
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <Link to={`/app/groups/${d.address}`} className="-mx-2 grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 rounded-control px-2 py-1 transition-colors hover:bg-surface-2 sm:grid-cols-[1.4fr_1fr_auto]">
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{d.config.name}</span>
            {g.isOrganizer && <Badge tone="warning">Organizer</Badge>}
          </span>
          <span className="mt-0.5 block text-[12px] text-subtle">
            {d.state.status === GroupStatus.Open ? `${d.state.joinedCount}/${d.config.memberCount} joined` : `Round ${Math.min(d.state.currentRound, d.state.totalRounds)} of ${d.state.totalRounds}`} · <span className="num">{formatUSDC(d.config.contributionAmount, { digits: 0 })}</span> per round
          </span>
        </span>
        <span className="hidden sm:block">
          <ProgressBar value={groupProgress(d)} size="sm" label="Progress" />
        </span>
        <span className="flex items-center gap-2">
          {d.state.status === GroupStatus.Active && <PhaseBadge phase={phase} />}
          <Badge tone={h.tone} className="hidden md:inline-flex">
            {h.label}
          </Badge>
        </span>
      </Link>
    </li>
  );
}

function ContributionChart({ series }: { series: { t: number; cumulative: bigint; amount: bigint; group: string }[] }) {
  // Start the line at zero just before the first payment, so one payment still draws a step.
  const first = series[0];
  const data = [{ t: first.t - 60, v: 0, p: { ...first, amount: 0n, cumulative: 0n } }, ...series.map((p) => ({ t: p.t, v: Number(p.cumulative) / 1e6, p }))];
  return (
    <div className="h-56" role="img" aria-label={`Cumulative contributions: ${formatUSDC(series[series.length - 1].cumulative)} mUSDC over ${series.length} payments`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="contrib-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-viz-1)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--color-viz-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })} tick={{ fill: "var(--color-subtle)", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={40} />
          <YAxis width={48} tick={{ fill: "var(--color-subtle)", fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}K` : String(v))} />
          <RTooltip cursor={{ stroke: "var(--color-line-strong)" }} content={<ChartTip />} />
          <Area type="stepAfter" dataKey="v" stroke="var(--color-viz-1)" strokeWidth={2} fill="url(#contrib-fill)" isAnimationActive={false} activeDot={{ r: 4, stroke: "var(--color-surface)", strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartTip({ active, payload }: { active?: boolean; payload?: { payload: { p: { t: number; cumulative: bigint; amount: bigint; group: string } } }[] }) {
  if (!active || !payload?.length) return null;
  const { p } = payload[0].payload;
  return (
    <div className="rounded-xl bg-surface-3 px-3.5 py-2.5 text-[12.5px] shadow-raised ring-1 ring-line-strong">
      <p className="text-subtle">{p.t ? formatDateTime(p.t) : ""}</p>
      <p className="mt-1">
        Paid <span className="num">{formatUSDC(p.amount)}</span> to {p.group}
      </p>
      <p className="mt-0.5 font-semibold">
        Total <span className="num">{formatUSDC(p.cumulative)}</span> mUSDC
      </p>
    </div>
  );
}

function Feed({ rows, account, now }: { rows: FeedRow[] | undefined; account: string | null; now: number }) {
  if (!rows) return <Skeleton className="h-40" />;
  if (rows.length === 0) return <p className="text-[13px] text-muted">No activity yet.</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <span className="flex min-w-0 items-center gap-3">
            <span className={`size-2 shrink-0 rounded-full ${r.tone === "danger" ? "bg-danger" : r.tone === "warning" ? "bg-warning" : r.tone === "success" ? "bg-success" : "bg-primary"}`} aria-hidden />
            <span className="min-w-0">
              <span className="block truncate">
                {r.member ? (sameAddress(r.member, account) ? "You" : `${r.member.slice(0, 6)}…${r.member.slice(-4)}`) : "Everyone"} · {r.label}
                {r.round ? ` · round ${r.round}` : ""}
              </span>
              <span className="block truncate text-[12px] text-subtle">{r.groupName}</span>
            </span>
          </span>
          <span className="shrink-0 text-right">
            {r.amount !== null && <Money value={r.amount} unit={false} className="block text-[13px]" />}
            <span className="block text-[11.5px] text-subtle">{timeAgo(r.timestamp, now)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Not connected: platform-wide figures and activity. */
function Visitor() {
  const w = useWallet();
  const all = useGroups();
  const now = useChainNow(5000);
  const recent = useMemo(() => all.data?.slice(0, 8).map((g) => g.address), [all.data]);
  const details = useGroupsWithEvents(recent);
  const rows = useMemo(() => (details.data ? feed(details.data, 10) : undefined), [details.data]);
  const totals = useMemo(() => {
    const list = all.data ?? [];
    const active = list.filter((g) => g.state.status === GroupStatus.Active);
    return {
      groups: list.length,
      active: active.length,
      members: list.reduce((a, g) => a + g.state.joinedCount, 0),
      perRound: active.reduce((a, g) => a + g.state.pot, 0n),
    };
  }, [all.data]);
  return (
    <div className="space-y-6">
      <Card padding="lg" glow className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute -top-20 -right-10 size-64 rounded-full bg-primary/12 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">Connect a wallet to see your dashboard</h2>
            <p className="mt-1.5 max-w-xl text-sm text-muted">Your contributions, payouts, dividends and deadlines across every group, computed from on-chain data. You can browse everything without a wallet.</p>
          </div>
          <Button size="lg" icon={<Wallet className="size-4" />} onClick={() => w.connect()} disabled={w.status === "unavailable"}>
            {w.status === "unavailable" ? "No wallet detected" : "Connect wallet"}
          </Button>
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Groups" count={totals.groups} icon={<PiggyBank className="size-4" />} />
        <StatCard label="Running now" count={totals.active} icon={<Activity className="size-4" />} tone="success" />
        <StatCard label="Members" count={totals.members} icon={<Wallet className="size-4" />} tone="info" />
        <StatCard label="Pots this round" amount={totals.perRound} icon={<Coins className="size-4" />} tone="warning" hint="Sum of every active group's pot" />
      </div>
      <Card>
        <CardHeader title={<span className="flex items-center gap-2"><Activity className="size-4 text-success" /> Live blockchain activity</span>} subtitle="Across the most recent groups" />
        <Feed rows={rows} account={null} now={now} />
      </Card>
    </div>
  );
}

