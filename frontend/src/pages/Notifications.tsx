import { Link } from "react-router";
import { Bell, BellOff, CheckCheck, Wallet } from "lucide-react";
import { PageHeader } from "../components/layout/AppShell";
import { Badge, Button, Card, Countdown, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useNotifications } from "../data/hooks";
import { cn } from "../lib/cn";
import { markSeen, type Notification } from "../lib/notifications";
import { timeAgo } from "../lib/portfolio";
import { useChainNow } from "../web3/clock";
import { useWallet } from "../web3/wallet";

const DOT: Record<Notification["tone"], string> = { primary: "bg-primary", success: "bg-success", warning: "bg-warning", danger: "bg-danger", info: "bg-info" };

export function NotificationsPage() {
  const w = useWallet();
  const now = useChainNow();
  const { items, seen, unread, loading, error } = useNotifications(w.account, now);

  if (!w.account) {
    return (
      <>
        <PageHeader title="Notifications" />
        <EmptyState icon={<Wallet className="size-5" />} title="Connect your wallet" message="Deadlines, auction phases and results for your groups appear here." action={<Button onClick={() => w.connect()} disabled={w.status === "unavailable"}>Connect wallet</Button>} />
      </>
    );
  }

  const live = items?.filter((n) => n.kind === "deadline") ?? [];
  const history = items?.filter((n) => n.kind === "event") ?? [];

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Derived from your groups' on-chain state and events. Nothing is sent anywhere."
        action={
          unread > 0 && (
            <Button variant="secondary" icon={<CheckCheck className="size-4" />} onClick={() => markSeen(w.account!, (items ?? []).map((n) => n.id))}>
              Mark all as read
            </Button>
          )
        }
      />
      {error && !items ? (
        <ErrorState error={error} />
      ) : loading || !items ? (
        <Skeleton className="h-64" />
      ) : items.length === 0 ? (
        <EmptyState icon={<BellOff className="size-5" />} title="Nothing yet" message="Join a group and you'll see payment deadlines, auction phases and results here." action={<Button to="/app/explore">Explore groups</Button>} />
      ) : (
        <div className="space-y-8">
          <Section title="Needs attention" items={live} seen={seen} now={now} account={w.account} empty="You're all caught up." />
          <Section title="Activity" items={history} seen={seen} now={now} account={w.account} empty="No activity yet." />
        </div>
      )}
    </>
  );
}

function Section({ title, items, seen, now, account, empty }: { title: string; items: Notification[]; seen: Set<string>; now: number; account: string; empty: string }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
        <Bell className="size-4 text-primary-soft" /> {title}
      </h2>
      {items.length === 0 ? (
        <p className="text-[13px] text-muted">{empty}</p>
      ) : (
        <Card padding="none">
          <ul className="divide-y divide-line">
            {items.map((n) => {
              const unread = !seen.has(n.id);
              return (
                <li key={n.id}>
                  <Link to={n.href} onClick={() => markSeen(account, [n.id])} className={cn("flex items-start gap-3 px-5 py-4 transition-colors hover:bg-surface-2/60", unread && "bg-primary/[0.04]")}>
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[n.tone], !unread && "opacity-40")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={cn("text-sm", unread ? "font-semibold" : "font-medium text-muted")}>{n.title}</span>
                        {unread && <Badge tone="primary">New</Badge>}
                      </span>
                      <span className="mt-0.5 block text-[13px] text-muted">{n.body}</span>
                      <span className="mt-1 block text-[12px] text-subtle">{n.groupName}</span>
                    </span>
                    <span className="shrink-0 text-right text-[12.5px] text-muted">
                      {n.deadline ? n.deadline > now ? <>in <Countdown target={n.deadline} size="sm" /></> : "now" : timeAgo(n.at, now)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </section>
  );
}
