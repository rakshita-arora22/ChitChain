import { useMemo, useState } from "react";
import { Compass, Search, SearchX } from "lucide-react";
import { PageHeader } from "../components/layout/AppShell";
import { GroupCard } from "../components/groups/GroupCard";
import { Button, EmptyState, ErrorState, Input, Select, SkeletonCard } from "../components/ui";
import { useGroups } from "../data/hooks";
import type { GroupSummary } from "../data/types";
import { GroupStatus } from "../lib/phase";
import { UNIT } from "../lib/money";
import { useWallet } from "../web3/wallet";

type StatusFilter = "all" | "open" | "active" | "completed";
type SizeFilter = "all" | "small" | "medium" | "large";
type AmountFilter = "all" | "lt100" | "100to1000" | "gt1000";

const SIZE: Record<SizeFilter, (n: number) => boolean> = {
  all: () => true,
  small: (n) => n <= 5,
  medium: (n) => n > 5 && n <= 10,
  large: (n) => n > 10,
};
const AMOUNT: Record<AmountFilter, (v: bigint) => boolean> = {
  all: () => true,
  lt100: (v) => v < 100n * UNIT,
  "100to1000": (v) => v >= 100n * UNIT && v <= 1000n * UNIT,
  gt1000: (v) => v > 1000n * UNIT,
};
const STATUS: Record<StatusFilter, (g: GroupSummary) => boolean> = {
  all: (g) => g.state.status !== GroupStatus.Cancelled,
  open: (g) => g.state.status === GroupStatus.Open,
  active: (g) => g.state.status === GroupStatus.Active,
  completed: (g) => g.state.status === GroupStatus.Completed,
};

export function ExplorePage() {
  const { data, error, loading, refresh } = useGroups();
  const { account } = useWallet();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [size, setSize] = useState<SizeFilter>("all");
  const [amount, setAmount] = useState<AmountFilter>("all");

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter(
      (g) =>
        STATUS[status](g) &&
        SIZE[size](g.config.memberCount) &&
        AMOUNT[amount](g.config.contributionAmount) &&
        (!needle || g.config.name.toLowerCase().includes(needle) || g.address.toLowerCase().includes(needle) || g.organizer.toLowerCase().includes(needle)),
    );
  }, [data, q, status, size, amount]);

  const filtersOn = q || status !== "all" || size !== "all" || amount !== "all";
  const reset = () => {
    setQ("");
    setStatus("all");
    setSize("all");
    setAmount("all");
  };

  return (
    <>
      <PageHeader title="Explore Groups" subtitle="Every chit fund on ChitChain. Rules are public and enforced on-chain." action={<Button to="/app/create">Create a group</Button>} />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <Input
          aria-label="Search groups"
          placeholder="Search by name, group or organizer address"
          leading={<Search className="size-4" />}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="sm:col-span-2 lg:col-span-1"
        />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
          <option value="all">All statuses</option>
          <option value="open">Recruiting</option>
          <option value="active">Active</option>
          <option value="completed">Completed</option>
        </Select>
        <Select aria-label="Contribution" value={amount} onChange={(e) => setAmount(e.target.value as AmountFilter)}>
          <option value="all">Any contribution</option>
          <option value="lt100">Under 100</option>
          <option value="100to1000">100 – 1,000</option>
          <option value="gt1000">Over 1,000</option>
        </Select>
        <Select aria-label="Group size" value={size} onChange={(e) => setSize(e.target.value as SizeFilter)}>
          <option value="all">Any size</option>
          <option value="small">3–5 members</option>
          <option value="medium">6–10 members</option>
          <option value="large">11–20 members</option>
        </Select>
      </div>

      {error && !data ? (
        <ErrorState title="Couldn't load groups" error={error} onRetry={refresh} />
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <SkeletonCard key={i} lines={4} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        filtersOn ? (
          <EmptyState icon={<SearchX className="size-5" />} title="No groups match" message="Try a different search or clear the filters." action={<Button variant="secondary" onClick={reset}>Clear filters</Button>} />
        ) : (
          <EmptyState icon={<Compass className="size-5" />} title="No groups yet" message="Be the first: create a chit fund and invite your circle." action={<Button to="/app/create">Create a group</Button>} />
        )
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((g) => (
            <GroupCard key={g.address} group={g} account={account} />
          ))}
        </div>
      )}
    </>
  );
}
