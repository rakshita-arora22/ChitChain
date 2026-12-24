import { useMemo } from "react";
import { Gavel } from "lucide-react";
import { PageHeader } from "../components/layout/AppShell";
import { PhaseBadge } from "../components/groups/PhaseBadge";
import { Button, Card, Countdown, EmptyState, ErrorState, Money, SkeletonCard } from "../components/ui";
import { useGroups, useMyGroups } from "../data/hooks";
import type { GroupSummary } from "../data/types";
import { phaseAt } from "../lib/groups";
import { GroupStatus, Phase } from "../lib/phase";
import { useChainNow } from "../web3/clock";
import { useWallet } from "../web3/wallet";

export function AuctionsPage() {
  const { data, error, loading, refresh } = useGroups();
  const { account } = useWallet();
  const mine = useMyGroups(account);
  const now = useChainNow(5000);
  const memberOf = useMemo(() => new Set((mine.data?.member ?? []).map((a) => a.toLowerCase())), [mine.data]);

  const { live, upcoming } = useMemo(() => {
    const active = (data ?? []).filter((g) => g.state.status === GroupStatus.Active && g.state.currentRound < g.state.totalRounds);
    const withPhase = active.map((g) => ({ g, phase: phaseAt(g, now) }));
    return {
      live: withPhase.filter((x) => x.phase >= Phase.Commit && x.phase <= Phase.AwaitingSettlement),
      upcoming: withPhase.filter((x) => x.phase < Phase.Commit && memberOf.has(x.g.address.toLowerCase())),
    };
  }, [data, now, memberOf]);

  return (
    <>
      <PageHeader title="Auctions" subtitle="Live sealed-bid auctions. Bid amounts stay private until reveal." />
      {error && !data ? (
        <ErrorState error={error} onRetry={refresh} />
      ) : loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <>
          <h2 className="mb-3 text-[15px] font-semibold">Live now</h2>
          {live.length === 0 ? (
            <EmptyState icon={<Gavel className="size-5" />} title="No auctions running" message="An auction opens in each round once the grace period ends." className="mb-10" />
          ) : (
            <div className="mb-10 grid gap-4 md:grid-cols-2">
              {live.map(({ g, phase }) => (
                <AuctionCard key={g.address} g={g} phase={phase} member={memberOf.has(g.address.toLowerCase())} />
              ))}
            </div>
          )}
          {account && upcoming.length > 0 && (
            <>
              <h2 className="mb-3 text-[15px] font-semibold">Coming up in your groups</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {upcoming.map(({ g, phase }) => (
                  <AuctionCard key={g.address} g={g} phase={phase} member />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

function AuctionCard({ g, phase, member }: { g: GroupSummary; phase: Phase; member: boolean }) {
  const s = g.state;
  const target = phase === Phase.Commit ? s.commitEnd : phase === Phase.Reveal ? s.revealEnd : phase < Phase.Commit ? s.graceEnd : null;
  const label = phase === Phase.Commit ? "Commit closes in" : phase === Phase.Reveal ? "Reveal closes in" : phase < Phase.Commit ? "Opens in" : "Waiting for settlement";
  return (
    <Card interactive>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{g.config.name}</h3>
          <p className="mt-0.5 text-[13px] text-muted">
            Round {s.currentRound} of {s.totalRounds}
            {member && " · you're a member"}
          </p>
        </div>
        <PhaseBadge phase={phase} />
      </div>
      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-[12px] text-subtle">Pot</p>
          <p className="font-semibold">
            <Money value={s.pot} digits={0} />
          </p>
        </div>
        <div className="text-right">
          <p className="text-[12px] text-subtle">{label}</p>
          {target ? <Countdown target={target} className="text-lg font-semibold" /> : <p className="font-semibold text-success">Ready</p>}
        </div>
      </div>
      <Button className="mt-5" full variant={member ? "primary" : "secondary"} icon={<Gavel className="size-4" />} to={`/app/groups/${g.address}/auction`}>
        Enter auction room
      </Button>
    </Card>
  );
}
