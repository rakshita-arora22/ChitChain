import { ExternalLink } from "lucide-react";
import { explorerTx } from "../../config/chains";
import type { ActivityRow } from "../../lib/events";
import { sameAddress } from "../../lib/groups";
import { formatDateTime } from "../../lib/time";
import { AddressChip, Badge, DataTable, EmptyState, Money, type Column } from "../ui";

export function ActivityTable({ rows, loading, account, emptyTitle = "No activity yet" }: { rows: ActivityRow[] | undefined; loading?: boolean; account: string | null; emptyTitle?: string }) {
  const columns: Column<ActivityRow>[] = [
    { key: "type", header: "Type", cell: (r) => <Badge tone={r.tone}>{r.category}</Badge> },
    { key: "what", header: "Event", cell: (r) => <span className="text-[13px]">{r.label}</span> },
    { key: "member", header: "Member", cell: (r) => (r.member ? <AddressChip address={r.member} you={sameAddress(r.member, account)} copy={false} /> : <span className="text-subtle">All</span>) },
    { key: "amount", header: "Amount", align: "right", cell: (r) => (r.amount !== null ? <Money value={r.amount} unit={false} /> : <span className="text-subtle">—</span>) },
    { key: "round", header: "Round", align: "right", hideOnMobile: true, cell: (r) => <span className="num text-muted">{r.round ?? "—"}</span> },
    { key: "date", header: "Date", hideOnMobile: true, cell: (r) => <span className="text-[13px] text-muted">{r.timestamp ? formatDateTime(r.timestamp) : `Block ${r.blockNumber}`}</span> },
    {
      key: "tx",
      header: "Tx",
      align: "right",
      cell: (r) => {
        const url = explorerTx(r.txHash);
        const short = `${r.txHash.slice(0, 8)}…`;
        return url ? (
          <a href={url} target="_blank" rel="noreferrer" className="num inline-flex items-center gap-1 text-[12.5px] text-primary-soft hover:underline">
            {short} <ExternalLink className="size-3" />
          </a>
        ) : (
          <span className="num text-[12.5px] text-subtle">{short}</span>
        );
      },
    },
  ];
  return <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty={<EmptyState title={emptyTitle} message="Every contribution, bid and payout appears here as soon as it's on-chain." />} />;
}
