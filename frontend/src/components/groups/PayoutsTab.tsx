import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, Banknote } from "lucide-react";
import type { AccountView, GroupDetail, RoundResult } from "../../data/types";
import { toActivity } from "../../lib/events";
import { sameAddress } from "../../lib/groups";
import { formatUSDC } from "../../lib/money";
import { GroupStatus } from "../../lib/phase";
import type { IndexedLog } from "../../web3/indexer";
import { claimFinalTx, withdrawTx } from "../../web3/actions";
import { useTx } from "../../web3/tx";
import { useWallet } from "../../web3/wallet";
import { Button, Card, CardHeader, DataTable, EmptyState, InfoTip, Money, TERMS, type Column } from "../ui";
import { ActivityTable } from "./ActivityTable";

/** Where each unit of a round's pot went. The five parts always add up to the pot. */
export interface PotSplit {
  round: number;
  claimable: bigint;
  retained: bigint;
  netDividend: bigint;
  commission: bigint;
  shortfall: bigint;
  winnerDefaulted: boolean;
}

export function splitPot(r: RoundResult, pot: bigint, winnerDefaulted: boolean): PotSplit {
  const available = pot - r.shortfall;
  const funded = r.discount < available ? r.discount : available;
  return {
    round: r.round,
    // A defaulted winner's payout repays debt first and is held: nothing is claimable now.
    claimable: winnerDefaulted ? 0n : r.grossPayout - r.retained,
    retained: winnerDefaulted ? r.grossPayout : r.retained,
    netDividend: funded - r.commission,
    commission: r.commission,
    shortfall: r.shortfall,
    winnerDefaulted,
  };
}

const SERIES = [
  { key: "claimable", label: "Winner: claimable now", color: "var(--color-viz-1)" },
  { key: "retained", label: "Winner: held as security", color: "var(--color-viz-2)" },
  { key: "netDividend", label: "Dividend to all members", color: "var(--color-viz-3)" },
  { key: "commission", label: "Organizer commission", color: "var(--color-viz-4)" },
  { key: "shortfall", label: "Shortfall (uncovered dues)", color: "var(--color-danger)" },
] as const;

type SeriesKey = (typeof SERIES)[number]["key"];
const toNum = (v: bigint) => Number(v) / 1e6; // chart geometry only; every number shown is formatted from bigint

export function PayoutsTab({ g, acct, events }: { g: GroupDetail; acct: AccountView | undefined; events: IndexedLog[] | undefined }) {
  const { account } = useWallet();
  const tx = useTx();
  const [onlyMine, setOnlyMine] = useState(true);
  const me = g.members.find((m) => sameAddress(m.account, account));
  const isOrg = sameAddress(g.organizer, account);

  const splits = useMemo(
    () => g.rounds.map((r) => splitPot(r, g.state.pot, !!g.members.find((m) => sameAddress(m.account, r.winner))?.defaulted)),
    [g.rounds, g.members, g.state.pot],
  );
  const hasShortfall = splits.some((s) => s.shortfall > 0n);
  const series = SERIES.filter((s) => s.key !== "shortfall" || hasShortfall);
  const chartData = splits.map((s) => ({ name: `Round ${s.round}`, split: s, ...Object.fromEntries(series.map((x) => [x.key, toNum(s[x.key as SeriesKey])])) }));

  const history = useMemo(() => {
    const rows = (events ?? []).map(toActivity).filter((x): x is NonNullable<typeof x> => !!x && (x.category === "Payouts" || x.category === "Refunds" || x.label === "Debt repaid"));
    return rows.filter((r) => !onlyMine || !account || sameAddress(r.member, account)).reverse();
  }, [events, onlyMine, account]);

  const withdrawable = acct?.withdrawable ?? 0n;
  const canClaim = g.state.status === GroupStatus.Completed && ((me && !me.finalClaimed) || (isOrg && g.state.bondRemaining > 0n));
  const estimate = me ? me.collateral + me.retainedSecurity + me.credit + (me.defaulted ? 0n : g.recoveryShare) : g.state.bondRemaining;

  return (
    <div className="space-y-6">
      {account && (
        <Card>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[13px] text-muted">Your withdrawable balance</p>
              <p className="mt-1 text-3xl font-semibold">
                <Money value={withdrawable} />
              </p>
              <p className="mt-1 text-[12.5px] text-subtle">Payouts, commission and refunds collect here. Withdraw sends all of it to your wallet.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canClaim && (
                <Button variant="secondary" onClick={() => tx.run(claimFinalTx(g.address, estimate))}>
                  {me ? "Make final claim" : "Claim bond"}
                </Button>
              )}
              <Button icon={<Banknote className="size-4" />} disabled={withdrawable === 0n} onClick={() => tx.run(withdrawTx(g.address, withdrawable))}>
                Withdraw
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Where every unit of each pot went" subtitle={`Each bar is one round's pot of ${formatUSDC(g.state.pot)} mUSDC. Penalties are shared on top of this as extra dividend.`} />
        {splits.length === 0 ? (
          <EmptyState title="No rounds settled yet" message="Once a round settles, its pot is broken down here." />
        ) : (
          <>
            <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-2" aria-label="Legend">
              {series.map((s) => (
                <li key={s.key} className="flex items-center gap-2 text-[12.5px] text-muted">
                  <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
                  {s.label}
                  {s.key === "shortfall" && <AlertTriangle className="size-3.5 text-danger" aria-hidden />}
                </li>
              ))}
            </ul>
            <div style={{ height: Math.max(120, splits.length * 44 + 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }} barCategoryGap={10}>
                  <CartesianGrid horizontal={false} stroke="var(--color-line)" />
                  <XAxis type="number" domain={[0, toNum(g.state.pot)]} tick={{ fill: "var(--color-subtle)", fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString()} />
                  <YAxis type="category" dataKey="name" width={72} tick={{ fill: "var(--color-muted)", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <RTooltip cursor={{ fill: "rgb(255 255 255 / 0.03)" }} content={<SplitTooltip />} />
                  {series.map((s) => (
                    <Bar key={s.key} dataKey={s.key} stackId="pot" fill={s.color} stroke="var(--color-surface)" strokeWidth={2} isAnimationActive={false} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <SplitTable splits={splits} hasShortfall={hasShortfall} />
          </>
        )}
      </Card>

      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold">Payout history</h3>
          {account && (
            <label className="flex items-center gap-2 text-[13px] text-muted">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="accent-[var(--color-primary)]" /> Only mine
            </label>
          )}
        </div>
        <ActivityTable rows={history} loading={!events} account={account} emptyTitle="No payouts yet" />
      </div>
    </div>
  );
}

function SplitTooltip({ active, payload }: { active?: boolean; payload?: { payload: { name: string; split: PotSplit } }[] }) {
  if (!active || !payload?.length) return null;
  const { name, split } = payload[0].payload;
  return (
    <div className="rounded-xl bg-surface-3 px-3.5 py-2.5 text-[12.5px] shadow-raised ring-1 ring-line-strong">
      <p className="mb-1.5 font-semibold">{name}</p>
      {SERIES.filter((s) => s.key !== "shortfall" || split.shortfall > 0n).map((s) => (
        <p key={s.key} className="flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-muted">
            <span className="size-2 rounded-sm" style={{ background: s.color }} />
            {s.label}
          </span>
          <span className="num text-text">{formatUSDC(split[s.key as SeriesKey])}</span>
        </p>
      ))}
      {split.winnerDefaulted && <p className="mt-1.5 text-warning">Winner had defaulted: payout repays debt first, rest held.</p>}
    </div>
  );
}

/** The same numbers as a table (accessible alternative to the chart). */
function SplitTable({ splits, hasShortfall }: { splits: PotSplit[]; hasShortfall: boolean }) {
  const cols: Column<PotSplit>[] = [
    { key: "r", header: "Round", cell: (s) => <span className="num">{s.round}</span> },
    { key: "c", header: "Claimable", align: "right", cell: (s) => <Money value={s.claimable} unit={false} /> },
    { key: "h", header: <span className="inline-flex items-center gap-1">Held <InfoTip>{TERMS.retention}</InfoTip></span>, align: "right", cell: (s) => <Money value={s.retained} unit={false} /> },
    { key: "d", header: <span className="inline-flex items-center gap-1">Dividend <InfoTip>{TERMS.dividend}</InfoTip></span>, align: "right", cell: (s) => <Money value={s.netDividend} unit={false} /> },
    { key: "m", header: "Commission", align: "right", cell: (s) => <Money value={s.commission} unit={false} /> },
    ...(hasShortfall ? [{ key: "s", header: "Shortfall", align: "right" as const, cell: (s: PotSplit) => <Money value={s.shortfall} unit={false} className="text-danger" /> }] : []),
  ];
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-[13px] font-medium text-primary-soft">Show as table</summary>
      <DataTable className="mt-3" columns={cols} rows={splits} rowKey={(s) => String(s.round)} />
    </details>
  );
}
