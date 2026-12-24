import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ExternalLink, Search } from "lucide-react";
import { PageHeader } from "../components/layout/AppShell";
import { AddressChip, Badge, Button, DataTable, EmptyState, ErrorState, Input, Money, type Column } from "../components/ui";
import { explorerTx } from "../config/chains";
import { useGroups, useGroupsWithEvents, useMyGroups } from "../data/hooks";
import { cn } from "../lib/cn";
import type { EventCategory } from "../lib/events";
import { sameAddress } from "../lib/groups";
import { feed, type FeedRow } from "../lib/portfolio";
import { formatDateTime } from "../lib/time";
import { useWallet } from "../web3/wallet";

const FILTERS: EventCategory[] = ["Contributions", "Collateral", "Auctions", "Dividends", "Payouts", "Penalties", "Refunds"];
const PAGE = 50;

export function TransactionsPage() {
  const { account } = useWallet();
  const all = useGroups();
  const mine = useMyGroups(account);
  const [scope, setScope] = useState<"mine" | "all">(account ? "mine" : "all");
  const [cats, setCats] = useState<Set<EventCategory>>(new Set());
  const [onlyMe, setOnlyMe] = useState(false);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);

  const effectiveScope = account ? scope : "all";
  const addresses = useMemo(() => {
    if (effectiveScope === "mine") {
      if (!mine.data) return undefined;
      return [...new Set([...mine.data.member, ...mine.data.organizer])];
    }
    return all.data?.map((g) => g.address);
  }, [effectiveScope, mine.data, all.data]);
  const data = useGroupsWithEvents(addresses);
  const rows = useMemo(() => (data.data ? feed(data.data, 100_000) : undefined), [data.data]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows?.filter(
      (r) =>
        r.category !== "Lifecycle" &&
        (cats.size === 0 || cats.has(r.category)) &&
        (!onlyMe || sameAddress(r.member, account)) &&
        (!needle || r.txHash.toLowerCase().includes(needle) || r.member?.toLowerCase().includes(needle) || r.groupName.toLowerCase().includes(needle)),
    );
  }, [rows, cats, onlyMe, q, account]);

  const toggle = (c: EventCategory) =>
    setCats((s) => {
      const n = new Set(s);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });

  const cols: Column<FeedRow>[] = [
    { key: "type", header: "Type", cell: (r) => <Badge tone={r.tone}>{r.category}</Badge> },
    {
      key: "event",
      header: "Event",
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block text-[13px]">{r.label}</span>
          <Link to={`/app/groups/${r.group}`} className="block truncate text-[12px] text-subtle hover:text-primary-soft">
            {r.groupName}
          </Link>
        </span>
      ),
    },
    { key: "member", header: "Member", cell: (r) => (r.member ? <AddressChip address={r.member} you={sameAddress(r.member, account)} copy={false} /> : <span className="text-subtle">All members</span>) },
    { key: "amount", header: "Amount", align: "right", cell: (r) => (r.amount !== null ? <Money value={r.amount} unit={false} /> : <span className="text-subtle">—</span>) },
    { key: "round", header: "Round", align: "right", hideOnMobile: true, cell: (r) => <span className="num text-muted">{r.round ?? "—"}</span> },
    { key: "date", header: "Date", hideOnMobile: true, cell: (r) => <span className="text-[13px] text-muted">{r.timestamp ? formatDateTime(r.timestamp) : `Block ${r.blockNumber}`}</span> },
    { key: "status", header: "Status", hideOnMobile: true, cell: () => <Badge tone="success">Confirmed</Badge> },
    {
      key: "tx",
      header: "Tx hash",
      align: "right",
      cell: (r) => {
        const url = explorerTx(r.txHash);
        const label = `${r.txHash.slice(0, 8)}…${r.txHash.slice(-4)}`;
        return url ? (
          <a href={url} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-1 text-[12.5px] text-primary-soft hover:underline">
            {label} <ExternalLink className="size-3" />
          </a>
        ) : (
          <span className="num text-[12.5px] text-subtle" title={r.txHash}>
            {label}
          </span>
        );
      },
    },
  ];

  const error = data.error ?? all.error;
  return (
    <>
      <PageHeader title="Transactions" subtitle="Every contribution, bid, penalty and payout, read from on-chain events." />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by type">
          {FILTERS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cats.has(c)}
              onClick={() => toggle(c)}
              className={cn("rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors hairline", cats.has(c) ? "border-primary/50 bg-primary/15 text-primary-soft" : "bg-surface-2/60 text-muted hover:text-text")}
            >
              {c}
            </button>
          ))}
          {cats.size > 0 && (
            <button type="button" onClick={() => setCats(new Set())} className="text-[12.5px] text-subtle hover:text-text">
              Clear
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {account && (
            <div className="flex rounded-control bg-surface-2 p-0.5 hairline" role="group" aria-label="Scope">
              {(["mine", "all"] as const).map((s) => (
                <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)} className={cn("rounded-[11px] px-3 py-1.5 text-[12.5px] font-medium", scope === s ? "bg-surface-3 text-text" : "text-muted")}>
                  {s === "mine" ? "My groups" : "All groups"}
                </button>
              ))}
            </div>
          )}
          {account && (
            <label className="flex items-center gap-2 text-[13px] text-muted">
              <input type="checkbox" checked={onlyMe} onChange={(e) => setOnlyMe(e.target.checked)} className="accent-[var(--color-primary)]" /> Only my actions
            </label>
          )}
        </div>
      </div>
      <Input aria-label="Search transactions" className="mb-5" placeholder="Search by tx hash, address or group" leading={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} />
      {error && !rows ? (
        <ErrorState error={error} onRetry={data.refresh} />
      ) : (
        <>
          <DataTable
            columns={cols}
            rows={filtered?.slice(0, shown)}
            loading={!filtered}
            rowKey={(r) => r.id}
            empty={<EmptyState title="No transactions" message={cats.size || q || onlyMe ? "Nothing matches these filters." : "Activity appears here as soon as it's on-chain."} />}
          />
          {filtered && filtered.length > shown && (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({filtered.length - shown} left)
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
