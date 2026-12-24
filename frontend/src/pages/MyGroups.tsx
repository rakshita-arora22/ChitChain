import { useMemo } from "react";
import { Crown, Users, Wallet } from "lucide-react";
import { PageHeader } from "../components/layout/AppShell";
import { GroupCard } from "../components/groups/GroupCard";
import { Button, EmptyState, ErrorState, SkeletonCard } from "../components/ui";
import { useGroups, useMyGroups } from "../data/hooks";
import { useWallet } from "../web3/wallet";

export function MyGroupsPage() {
  const w = useWallet();
  const mine = useMyGroups(w.account);
  const all = useGroups();

  const [member, organizer] = useMemo(() => {
    const byAddr = new Map((all.data ?? []).map((g) => [g.address.toLowerCase(), g]));
    const pick = (xs: string[] = []) => xs.map((a) => byAddr.get(a.toLowerCase())).filter((g): g is NonNullable<typeof g> => !!g);
    return [pick(mine.data?.member), pick(mine.data?.organizer)];
  }, [all.data, mine.data]);

  if (!w.account) {
    return (
      <>
        <PageHeader title="My Groups" />
        <EmptyState
          icon={<Wallet className="size-5" />}
          title="Connect your wallet"
          message="See the groups you've joined and the ones you organize."
          action={w.status === "unavailable" ? <Button href="https://metamask.io/download/">Get MetaMask</Button> : <Button onClick={() => w.connect()}>Connect wallet</Button>}
        />
      </>
    );
  }

  const loading = mine.loading || all.loading;
  const error = mine.error ?? all.error;
  const section = (title: string, icon: React.ReactNode, list: typeof member, empty: React.ReactNode) => (
    <section className="mb-10">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold">
        {icon} {title} <span className="num text-sm font-normal text-subtle">{loading ? "" : list.length}</span>
      </h2>
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <SkeletonCard lines={4} />
          <SkeletonCard lines={4} />
        </div>
      ) : list.length === 0 ? (
        empty
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((g) => (
            <GroupCard key={g.address} group={g} account={w.account} />
          ))}
        </div>
      )}
    </section>
  );

  return (
    <>
      <PageHeader title="My Groups" subtitle="Groups you've joined and groups you organize." />
      {error && !mine.data ? (
        <ErrorState error={error} onRetry={() => (mine.refresh(), all.refresh())} />
      ) : (
        <>
          {section("Member", <Users className="size-4 text-primary-soft" />, member, <EmptyState title="You haven't joined a group" message="Browse open groups and take a seat." action={<Button to="/app/explore">Explore groups</Button>} />)}
          {section("Organizer", <Crown className="size-4 text-warning" />, organizer, <EmptyState title="You don't organize a group" message="Set the rules, post a bond and invite members." action={<Button variant="secondary" to="/app/create">Create a group</Button>} />)}
        </>
      )}
    </>
  );
}
