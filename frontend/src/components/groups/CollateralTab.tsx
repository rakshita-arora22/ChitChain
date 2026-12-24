import { useMemo } from "react";
import { ExternalLink, ShieldCheck } from "lucide-react";
import { explorerTx } from "../../config/chains";
import type { GroupDetail, MemberInfo } from "../../data/types";
import { cn } from "../../lib/cn";
import { collateralSummary, paymentGrid, type Deduction, type PaymentMark } from "../../lib/collateral";
import { sameAddress } from "../../lib/groups";
import { MEMBER_STATUS_TONE, memberStatus, GroupStatus, Phase } from "../../lib/phase";
import { formatDateTime } from "../../lib/time";
import type { IndexedLog } from "../../web3/indexer";
import { useWallet } from "../../web3/wallet";
import { AddressChip, Badge, Card, CardHeader, DataTable, EmptyState, InfoTip, Money, Select, TERMS, type Column } from "../ui";
import { useState } from "react";

const SEGMENTS = [
  { key: "available", label: "Available collateral", color: "var(--color-viz-1)" },
  { key: "retained", label: "Retained winner security", color: "var(--color-viz-2)" },
  { key: "dues", label: "Seized for missed dues", color: "var(--color-viz-4)" },
  { key: "penalties", label: "Seized for penalties", color: "var(--color-danger)" },
] as const;

export function CollateralTab({ g, events, phase }: { g: GroupDetail; events: IndexedLog[] | undefined; phase: Phase }) {
  const { account } = useWallet();
  const me = g.members.find((m) => sameAddress(m.account, account));
  const [selected, setSelected] = useState<string | null>(null);
  const focus = g.members.find((m) => sameAddress(m.account, selected)) ?? me ?? g.members[0];

  if (g.members.length === 0) return <EmptyState title="No members yet" message="Collateral appears here once members join." />;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={sameAddress(focus.account, account) ? "Your collateral" : "Member collateral"}
          subtitle="Deposited on joining. It covers missed payments and comes back at the end of the cycle."
          action={
            <Select aria-label="Member" value={focus.account} onChange={(e) => setSelected(e.target.value)} className="w-48">
              {g.members.map((m) => (
                <option key={m.account} value={m.account}>
                  #{m.joinOrder} {m.account.slice(0, 6)}…{m.account.slice(-4)}
                  {sameAddress(m.account, account) ? " (you)" : ""}
                </option>
              ))}
            </Select>
          }
        />
        <MemberCollateral g={g} m={focus} events={events} phase={phase} />
      </Card>

      <Card>
        <CardHeader title="Payment timeline" subtitle="Every member, every round." />
        <PaymentTimeline g={g} events={events} account={account} />
      </Card>

      <Card>
        <CardHeader title="Collateral deduction history" subtitle="Built from CollateralSeized and NoRevealPenalized events. Dues and penalties are shown separately." />
        <DeductionTable g={g} events={events} account={account} />
      </Card>
    </div>
  );
}

function MemberCollateral({ g, m, events, phase }: { g: GroupDetail; m: MemberInfo; events: IndexedLog[] | undefined; phase: Phase }) {
  const sum = useMemo(() => collateralSummary(events ?? [], m.account, g.config), [events, m.account, g.config]);
  const values: Record<(typeof SEGMENTS)[number]["key"], bigint> = {
    available: m.collateral,
    retained: m.retainedSecurity,
    dues: sum.seizedForDues,
    penalties: sum.seizedForPenalties,
  };
  const total = Object.values(values).reduce((a, b) => a + b, 0n);
  const status = g.state.status === GroupStatus.Open ? "Active" : memberStatus(phase, m);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <AddressChip address={m.account} />
        <Badge tone={MEMBER_STATUS_TONE[status]}>{status}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Fig label="Initial collateral" help={TERMS.collateral} value={g.config.collateralAmount} />
        <Fig label="Retained security" help={TERMS.retention} value={m.retainedSecurity} />
        <Fig label="Total locked" value={m.collateral + m.retainedSecurity} />
        <Fig label="Available collateral" value={m.collateral} />
        <Fig label="Outstanding debt" help={TERMS.debt} value={m.debt} tone={m.debt > 0n ? "text-danger" : undefined} />
        <Fig label="Penalties paid" value={sum.seizedForPenalties} tone={sum.seizedForPenalties > 0n ? "text-danger" : undefined} />
      </dl>
      <div className="mt-6">
        <div className="flex h-4 w-full gap-0.5 overflow-hidden rounded-full bg-surface-3" role="img" aria-label="Collateral breakdown">
          {total > 0n &&
            SEGMENTS.filter((s) => values[s.key] > 0n).map((s) => (
              <div key={s.key} title={`${s.label}: ${values[s.key]}`} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${Number((values[s.key] * 10_000n) / total) / 100}%`, background: s.color }} />
            ))}
        </div>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {SEGMENTS.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2/50 px-3 py-2 text-[12.5px] hairline">
              <span className="flex items-center gap-2 text-muted">
                <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden /> {s.label}
              </span>
              <Money value={values[s.key]} unit={false} />
            </li>
          ))}
        </ul>
        {sum.coveredByBond > 0n && (
          <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-muted">
            <ShieldCheck className="size-4 text-info" /> The organizer's bond covered <Money value={sum.coveredByBond} /> of this member's missed dues.
          </p>
        )}
      </div>
    </div>
  );
}

function Fig({ label, value, help, tone }: { label: string; value: bigint; help?: string; tone?: string }) {
  return (
    <div className="rounded-control bg-surface-2/60 p-3 hairline">
      <dt className="flex items-center gap-1 text-[11.5px] text-subtle">
        {label}
        {help && <InfoTip>{help}</InfoTip>}
      </dt>
      <dd className={cn("mt-1 font-semibold", tone)}>
        <Money value={value} unit={false} />
      </dd>
    </div>
  );
}

const MARK: Record<PaymentMark, { cls: string; label: string }> = {
  "on-time": { cls: "bg-success", label: "Paid on time" },
  late: { cls: "bg-warning", label: "Paid late" },
  missed: { cls: "bg-danger", label: "Missed (defaulted)" },
  pending: { cls: "bg-primary/40 ring-1 ring-primary", label: "Current round, not paid yet" },
  upcoming: { cls: "bg-surface-3", label: "Upcoming" },
};

function PaymentTimeline({ g, events, account }: { g: GroupDetail; events: IndexedLog[] | undefined; account: string | null }) {
  const started = g.state.status !== GroupStatus.Open;
  const grid = useMemo(
    () => paymentGrid(events ?? [], g.members.map((m) => m.account), g.state.totalRounds, started ? g.state.currentRound : 0, g.rounds.length),
    [events, g.members, g.state.totalRounds, g.state.currentRound, g.rounds.length, started],
  );
  if (!started) return <p className="text-[13px] text-muted">Payments start in round 1.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="text-[12.5px]">
        <thead>
          <tr>
            <th scope="col" className="pr-4 pb-2 text-left font-medium text-subtle">
              Member
            </th>
            {Array.from({ length: g.state.totalRounds }, (_, i) => (
              <th key={i} scope="col" className="num px-1.5 pb-2 text-center font-medium text-subtle">
                R{i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {g.members.map((m) => (
            <tr key={m.account}>
              <th scope="row" className="py-1.5 pr-4 text-left font-normal">
                <AddressChip address={m.account} you={sameAddress(m.account, account)} copy={false} link={false} />
              </th>
              {grid.get(m.account.toLowerCase())!.map((mark, i) => (
                <td key={i} className="px-1.5 py-1.5 text-center">
                  <span className={cn("inline-block size-3.5 rounded-full", MARK[mark].cls)} title={`Round ${i + 1}: ${MARK[mark].label}`} aria-label={`Round ${i + 1}: ${MARK[mark].label}`} role="img" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[12px] text-muted">
        {(Object.keys(MARK) as PaymentMark[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-full", MARK[k].cls)} aria-hidden /> {MARK[k].label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DeductionTable({ g, events, account }: { g: GroupDetail; events: IndexedLog[] | undefined; account: string | null }) {
  const rows = useMemo(
    () =>
      g.members
        .flatMap((m) => collateralSummary(events ?? [], m.account, g.config).deductions.map((d) => ({ ...d, member: m.account })))
        .sort((a, b) => b.round - a.round),
    [events, g.members, g.config],
  );
  const cols: Column<Deduction & { member: string }>[] = [
    { key: "m", header: "Member", cell: (d) => <AddressChip address={d.member} you={sameAddress(d.member, account)} copy={false} /> },
    { key: "k", header: "Reason", cell: (d) => <Badge tone={d.kind === "Missed dues" ? "warning" : d.kind === "Debt repaid" ? "info" : "danger"}>{d.kind}</Badge> },
    { key: "r", header: "Round", align: "right", cell: (d) => <span className="num">{d.round}</span> },
    { key: "c", header: "From collateral", align: "right", cell: (d) => <Money value={d.fromCollateral} unit={false} /> },
    { key: "s", header: "From retained", align: "right", hideOnMobile: true, cell: (d) => <Money value={d.fromRetained} unit={false} /> },
    { key: "b", header: "From bond", align: "right", hideOnMobile: true, cell: (d) => <Money value={d.fromBond} unit={false} /> },
    {
      key: "d",
      header: "Debt change",
      align: "right",
      cell: (d) => (d.toDebt === 0n ? <span className="num text-subtle">0.00</span> : <Money value={d.toDebt} unit={false} signed className={d.toDebt > 0n ? "text-danger" : "text-success"} />),
    },
    {
      key: "t",
      header: "Tx",
      align: "right",
      hideOnMobile: true,
      cell: (d) => {
        const url = explorerTx(d.txHash);
        const label = d.timestamp ? formatDateTime(d.timestamp) : `${d.txHash.slice(0, 8)}…`;
        return url ? (
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12.5px] text-primary-soft hover:underline">
            {label} <ExternalLink className="size-3" />
          </a>
        ) : (
          <span className="text-[12.5px] text-subtle">{label}</span>
        );
      },
    },
  ];
  return <DataTable columns={cols} rows={rows} rowKey={(d) => d.id} loading={!events} empty={<EmptyState title="No deductions" message="Nobody has missed a payment or failed to reveal a bid." />} />;
}
