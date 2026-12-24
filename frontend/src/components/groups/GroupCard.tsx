import { Link } from "react-router";
import { ArrowUpRight, Lock, Users } from "lucide-react";
import type { GroupSummary } from "../../data/types";
import { GroupStatus } from "../../lib/phase";
import { groupProgress, joinBlockReason } from "../../lib/groups";
import { AddressChip, Button, Card, Money, ProgressBar, Tooltip } from "../ui";
import { StatusBadge, VisibilityBadge } from "./PhaseBadge";

export function GroupCard({ group, account }: { group: GroupSummary; account: string | null }) {
  const { config: c, state: s } = group;
  const blocked = joinBlockReason(group, { account });
  const roundLabel =
    s.status === GroupStatus.Open ? "Not started" : s.status === GroupStatus.Completed ? `${s.totalRounds} / ${s.totalRounds}` : s.status === GroupStatus.Cancelled ? "—" : `${s.currentRound} / ${s.totalRounds}`;
  const to = `/app/groups/${group.address}`;

  return (
    <Card interactive padding="none" className="group flex flex-col overflow-hidden">
      <Link to={to} className="flex-1 p-5" aria-label={`Open ${c.name}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[16px] font-semibold">{c.name}</h3>
            <p className="mt-0.5 line-clamp-1 text-[13px] text-muted">{c.description || "No description"}</p>
          </div>
          <ArrowUpRight className="size-4 shrink-0 text-subtle transition-colors group-hover:text-primary-soft" aria-hidden />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <StatusBadge status={s.status} />
          <VisibilityBadge inviteOnly={c.inviteOnly} />
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3.5 text-sm">
          <div>
            <dt className="text-[12px] text-subtle">Per round</dt>
            <dd className="mt-0.5 font-medium">
              <Money value={c.contributionAmount} digits={0} />
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-subtle">Security deposit</dt>
            <dd className="mt-0.5 font-medium">
              <Money value={c.collateralAmount} digits={0} />
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-subtle">Members</dt>
            <dd className="num mt-0.5 flex items-center gap-1.5 font-medium">
              <Users className="size-3.5 text-subtle" aria-hidden />
              {s.joinedCount} / {c.memberCount}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-subtle">Round</dt>
            <dd className="num mt-0.5 font-medium">{roundLabel}</dd>
          </div>
        </dl>
        <ProgressBar className="mt-5" size="sm" value={groupProgress(group)} tone={s.status === GroupStatus.Open ? "info" : "primary"} label="Progress" />
      </Link>
      <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
        <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-subtle">
          by <AddressChip address={group.organizer} copy={false} link={false} />
        </span>
        {blocked ? (
          <Tooltip content={blocked}>
            <span tabIndex={0}>
              <Button size="sm" variant="secondary" disabled icon={c.inviteOnly && blocked === "Invite only" ? <Lock className="size-3.5" /> : undefined}>
                Join
              </Button>
            </span>
          </Tooltip>
        ) : (
          <Button size="sm" to={`${to}?action=join`}>
            Join
          </Button>
        )}
      </div>
    </Card>
  );
}
