import { useMemo, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { PageHeader } from "../components/layout/AppShell";
import { Card, CardHeader, DataTable, EmptyState, ErrorState, Select, Skeleton, StatCard, type Column } from "../components/ui";
import { useGroups, useGroupsWithEvents } from "../data/hooks";
import { analytics, type RoundRow } from "../lib/analytics";
import { formatUSDC } from "../lib/money";
import { DEMO_MODE } from "../settings";

const n6 = (v: bigint) => Number(v) / 1e6; // chart geometry only; labels are formatted from bigint
const axis = { fill: "var(--color-subtle)", fontSize: 11 };

export function AnalyticsPage() {
  const all = useGroups();
  const [scope, setScope] = useState("all");
  const addresses = useMemo(() => (all.data ? (scope === "all" ? all.data.map((g) => g.address) : [scope]) : undefined), [all.data, scope]);
  const data = useGroupsWithEvents(addresses);
  const a = useMemo(() => (data.data ? analytics(data.data, scope === "all") : null), [data.data, scope]);

  const pct = (x: number, y: number) => (y === 0 ? "—" : `${Math.round((x / y) * 100)}%`);

  return (
    <>
      <PageHeader
        title="Analytics"
        subtitle={DEMO_MODE ? "Collections, payouts, dividends and defaults across the sample groups." : "Collections, payouts, dividends and defaults, computed from on-chain events."}
        action={
          <Select aria-label="Scope" value={scope} onChange={(e) => setScope(e.target.value)} className="w-64">
            <option value="all">All groups</option>
            {all.data?.map((g) => (
              <option key={g.address} value={g.address}>
                {g.config.name}
              </option>
            ))}
          </Select>
        }
      />
      {(data.error ?? all.error) && !a ? (
        <ErrorState error={data.error ?? all.error} onRetry={data.refresh} />
      ) : !a ? (
        <div className="grid gap-4 sm:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard label="Total collection" amount={a.totalCollection} hint={`${a.paymentsMade} contributions`} />
            <StatCard label="Contribution completion" suffix="%" count={a.paymentsExpected ? Math.round((a.paymentsMade / a.paymentsExpected) * 100) : 0} hint={`${a.paymentsMade} of ${a.paymentsExpected} expected · ${pct(a.onTime, a.paymentsMade)} on time`} tone="success" />
            <StatCard label="Dividends distributed" amount={a.dividendsDistributed} tone="info" hint="Shared equally by members" />
            <StatCard label="Payouts" amount={a.payouts} tone="success" hint={`Gross, across ${a.rounds.length} settled rounds`} />
            <StatCard label="Outstanding dues" amount={a.outstanding} tone={a.outstanding > 0n ? "danger" : "neutral"} hint="Debt not covered by collateral" />
            <StatCard label="Defaulted members" count={a.defaulted} tone={a.defaulted > 0 ? "warning" : "neutral"} hint={`${pct(a.defaulted, a.members)} of ${a.members} members`} />
          </div>

          {a.paymentsMade === 0 ? (
            <EmptyState title="No activity yet" message="Charts appear once members start contributing." />
          ) : (
            <>
              <div className="grid gap-6 lg:grid-cols-2">
                <ChartCard title="Contributions over time" subtitle="mUSDC paid per day">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={a.daily.map((d) => ({ ...d, v: n6(d.amount) }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--color-line)" />
                      <XAxis dataKey="day" tick={axis} axisLine={false} tickLine={false} tickFormatter={(d: string) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" })} minTickGap={24} />
                      <YAxis width={48} tick={axis} axisLine={false} tickLine={false} />
                      <RTooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={<Tip render={(p: { day: string; amount: bigint }) => [new Date(p.day).toLocaleDateString(), `${formatUSDC(p.amount)} mUSDC`]} />} />
                      <Bar dataKey="v" fill="var(--color-viz-1)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
                <ChartCard title="Payout distribution" subtitle="Gross payout to each round's winner (mUSDC)">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={a.rounds.map((r) => ({ ...r, v: n6(r.gross) }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--color-line)" />
                      <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} interval={0} />
                      <YAxis width={48} tick={axis} axisLine={false} tickLine={false} />
                      <RTooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={<Tip render={(r: RoundRow) => [`${r.group} · round ${r.round}`, `Gross ${formatUSDC(r.gross)} · discount ${formatUSDC(r.discount)}`]} />} />
                      <Bar dataKey="v" fill="var(--color-viz-2)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              </div>
              <div className="grid gap-6 lg:grid-cols-2">
                <ChartCard title="Dividend distribution" subtitle="Dividend credited to each member, per round (mUSDC)">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={a.rounds.map((r) => ({ ...r, v: n6(r.dividendPerMember) }))} margin={{ top: 8, right: 28, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--color-line)" />
                      <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} interval={0} />
                      <YAxis width={48} tick={axis} axisLine={false} tickLine={false} />
                      <RTooltip cursor={{ stroke: "var(--color-line-strong)" }} content={<Tip render={(r: RoundRow) => [`${r.group} · round ${r.round}`, `${formatUSDC(r.dividendPerMember)} mUSDC per member`]} />} />
                      <Line dataKey="v" stroke="var(--color-viz-3)" strokeWidth={2} dot={{ r: 4, fill: "var(--color-viz-3)", stroke: "var(--color-surface)", strokeWidth: 2 }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </ChartCard>
                <ChartCard
                  title="Auction participation"
                  subtitle="Members who could bid, committed and revealed, per auction round"
                  legend={[
                    ["Eligible", "var(--color-viz-1)"],
                    ["Committed", "var(--color-viz-2)"],
                    ["Revealed", "var(--color-viz-3)"],
                  ]}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={a.rounds.filter((r) => r.eligible > 0)} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
                      <CartesianGrid vertical={false} stroke="var(--color-line)" />
                      <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} interval={0} />
                      <YAxis width={32} tick={axis} axisLine={false} tickLine={false} allowDecimals={false} />
                      <RTooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={<Tip render={(r: RoundRow) => [`${r.group} · round ${r.round}`, `${r.eligible} eligible · ${r.committed} committed · ${r.revealed} revealed`]} />} />
                      <Bar dataKey="eligible" fill="var(--color-viz-1)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                      <Bar dataKey="committed" fill="var(--color-viz-2)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                      <Bar dataKey="revealed" fill="var(--color-viz-3)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              </div>
              <Card>
                <CardHeader title="Round-by-round performance" subtitle="Every settled round" />
                <RoundTable rows={a.rounds} />
              </Card>
            </>
          )}
        </div>
      )}
    </>
  );
}

function ChartCard({ title, subtitle, legend, children }: { title: string; subtitle: string; legend?: [string, string][]; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      {legend && (
        <ul className="-mt-1 mb-3 flex flex-wrap gap-x-4 gap-y-1" aria-label="Legend">
          {legend.map(([l, c]) => (
            <li key={l} className="flex items-center gap-1.5 text-[12px] text-muted">
              <span className="size-2.5 rounded-sm" style={{ background: c }} aria-hidden /> {l}
            </li>
          ))}
        </ul>
      )}
      <div className="h-56">{children}</div>
    </Card>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Tip({ active, payload, render }: { active?: boolean; payload?: { payload: any }[]; render: (p: any) => [string, string] }) {
  if (!active || !payload?.length) return null;
  const [title, line] = render(payload[0].payload);
  return (
    <div className="rounded-xl bg-surface-3 px-3.5 py-2.5 text-[12.5px] shadow-raised ring-1 ring-line-strong">
      <p className="font-semibold">{title}</p>
      <p className="num mt-0.5 text-muted">{line}</p>
    </div>
  );
}

function RoundTable({ rows }: { rows: RoundRow[] }) {
  const cols: Column<RoundRow>[] = [
    { key: "g", header: "Group", cell: (r) => <span className="text-[13px]">{r.group}</span> },
    { key: "r", header: "Round", align: "right", cell: (r) => <span className="num">{r.round}</span> },
    { key: "p", header: "Pot", align: "right", hideOnMobile: true, cell: (r) => <span className="num">{formatUSDC(r.pot)}</span> },
    { key: "d", header: "Discount", align: "right", cell: (r) => <span className="num">{formatUSDC(r.discount)}</span> },
    { key: "x", header: "Gross payout", align: "right", cell: (r) => <span className="num">{formatUSDC(r.gross)}</span> },
    { key: "v", header: "Dividend / member", align: "right", cell: (r) => <span className="num">{formatUSDC(r.dividendPerMember)}</span> },
    { key: "b", header: "Bids (rev./com./elig.)", align: "right", hideOnMobile: true, cell: (r) => <span className="num text-muted">{r.eligible ? `${r.revealed} / ${r.committed} / ${r.eligible}` : "final"}</span> },
  ];
  return <DataTable columns={cols} rows={rows} rowKey={(r) => `${r.group}:${r.round}`} empty={<p className="text-[13px] text-muted">No rounds settled yet.</p>} />;
}
