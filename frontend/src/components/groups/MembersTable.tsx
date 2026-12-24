import { Trophy } from "lucide-react";
import type { GroupDetail, MemberInfo } from "../../data/types";
import { MEMBER_STATUS_TONE, memberStatus, Phase, GroupStatus } from "../../lib/phase";
import { sameAddress } from "../../lib/groups";
import { AddressChip, Badge, DataTable, EmptyState, Money, type Column } from "../ui";

export function MembersTable({ group, phase, account }: { group: GroupDetail; phase: Phase; account: string | null }) {
  const started = group.state.status !== GroupStatus.Open;
  const columns: Column<MemberInfo>[] = [
    { key: "order", header: "#", cell: (m) => <span className="num text-subtle">{m.joinOrder}</span>, hideOnMobile: true, className: "w-10" },
    { key: "member", header: "Member", cell: (m) => <AddressChip address={m.account} you={sameAddress(m.account, account)} /> },
    {
      key: "status",
      header: "Status",
      cell: (m) => {
        const st = started ? memberStatus(phase, m) : "Active";
        return <Badge tone={MEMBER_STATUS_TONE[st]}>{started ? st : "Joined"}</Badge>;
      },
    },
    {
      key: "paid",
      header: "This round",
      cell: (m) => (!started ? <span className="text-subtle">—</span> : m.paidCurrentRound ? <span className="text-success">Paid</span> : <span className="text-muted">Unpaid</span>),
    },
    {
      key: "won",
      header: "Won",
      cell: (m) =>
        m.hasWon ? (
          <span className="inline-flex items-center gap-1 text-warning">
            <Trophy className="size-3.5" /> Round {m.wonRound}
          </span>
        ) : (
          <span className="text-subtle">Not yet</span>
        ),
    },
    { key: "collateral", header: "Collateral", align: "right", cell: (m) => <Money value={m.collateral} unit={false} /> },
    { key: "retained", header: "Retained", align: "right", hideOnMobile: true, cell: (m) => <Money value={m.retainedSecurity} unit={false} /> },
    { key: "credit", header: "Credit", align: "right", hideOnMobile: true, cell: (m) => <Money value={m.credit} unit={false} /> },
    {
      key: "debt",
      header: "Debt",
      align: "right",
      hideOnMobile: true,
      cell: (m) => (m.debt > 0n ? <Money value={m.debt} unit={false} className="text-danger" /> : <span className="num text-subtle">0.00</span>),
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={group.members}
      rowKey={(m) => m.account}
      empty={<EmptyState title="No members yet" message="The first person to join takes seat #1." />}
    />
  );
}
