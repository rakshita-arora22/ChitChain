import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { deriveNotifications, readSeen } from "../lib/notifications";
import { onRefresh } from "../web3/refresh";
import { useDataSource } from "./context";
import type { AccountView, GroupDetail, GroupSummary, MyGroups, TokenInfo } from "./types";
import type { IndexedLog } from "../web3/indexer";

export interface Query<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean; // true only until the first result
  refreshing: boolean;
  refresh(): void;
}

export const POLL_MS = 10_000;

/**
 * Shared by every hook instance with the same key: concurrent requests are
 * merged, and a result younger than 2 s is reused (the sidebar badge and the
 * Overview page read the same portfolio without fetching it twice).
 */
const shared = new Map<string, { at: number; value?: unknown; inflight?: Promise<unknown> }>();
function sharedFetch<T>(key: string, fetcher: () => Promise<T>, force: boolean): Promise<T> {
  const hit = shared.get(key);
  if (hit?.inflight) return hit.inflight as Promise<T>;
  if (!force && hit && "value" in hit && Date.now() - hit.at < 2000) return Promise.resolve(hit.value as T);
  const p = fetcher().then(
    (value) => (shared.set(key, { at: Date.now(), value }), value),
    (err) => {
      shared.delete(key);
      throw err;
    },
  );
  shared.set(key, { ...(hit ?? { at: 0 }), inflight: p });
  return p;
}

/**
 * Fetches on mount, polls every `intervalMs` while the tab is visible, and
 * refetches whenever a transaction confirms. Keeps the last good data if a
 * poll fails. `key` null disables the query.
 */
export function usePolling<T>(key: string | null, fetcher: () => Promise<T>, intervalMs = POLL_MS): Query<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(key !== null);
  const [refreshing, setRefreshing] = useState(false);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const busy = useRef(false);
  const keyRef = useRef(key);

  const run = useCallback(async (force = false) => {
    if (keyRef.current === null || busy.current) return;
    busy.current = true;
    const k = keyRef.current;
    setRefreshing(true);
    try {
      const result = await sharedFetch(k!, fetcherRef.current, force === true);
      if (keyRef.current === k) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (keyRef.current === k) setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      busy.current = false;
      if (keyRef.current === k) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    keyRef.current = key;
    setData(undefined);
    setError(null);
    setLoading(key !== null);
    if (key === null) return;
    run();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, intervalMs);
    const off = onRefresh(() => run(true));
    const onVisible = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      off();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, intervalMs, run]);

  return { data, error, loading, refreshing, refresh: () => void run(true) };
}

export function useGroups(): Query<GroupSummary[]> {
  const ds = useDataSource();
  return usePolling(`groups:${ds.kind}`, () => ds.listGroups());
}

export function useGroup(address: string | undefined): Query<GroupDetail> {
  const ds = useDataSource();
  return usePolling(address ? `group:${ds.kind}:${address}` : null, () => ds.getGroup(address!));
}

export function useAccountView(address: string | undefined, account: string | null): Query<AccountView> {
  const ds = useDataSource();
  return usePolling(address && account ? `acct:${ds.kind}:${address}:${account}` : null, () => ds.getAccountView(address!, account!));
}

export function useMyGroups(account: string | null): Query<MyGroups> {
  const ds = useDataSource();
  return usePolling(account ? `mine:${ds.kind}:${account}` : null, () => ds.myGroups(account!));
}

export function useGroupEvents(address: string | undefined, fromBlock: number | undefined): Query<IndexedLog[]> {
  const ds = useDataSource();
  return usePolling(
    address && fromBlock !== undefined ? `events:${ds.kind}:${address}` : null,
    () => ds.getEvents(address!, fromBlock!),
    15_000,
  );
}

export function useTokenInfo(account: string | null): Query<TokenInfo> {
  const ds = useDataSource();
  return usePolling(account ? `token:${ds.kind}:${account}` : null, () => ds.tokenInfo(account!));
}

/** Every group the account belongs to or organizes, with full detail and events. */
export function usePortfolio(account: string | null): Query<import("../lib/portfolio").PortfolioGroup[]> {
  const ds = useDataSource();
  return usePolling(account ? `portfolio:${ds.kind}:${account}` : null, async () => {
    const mine = await ds.myGroups(account!);
    const addrs = [...new Set([...mine.member, ...mine.organizer].map((a) => a.toLowerCase()))];
    return Promise.all(
      addrs.map(async (a) => {
        const detail = await ds.getGroup(a);
        const events = await ds.getEvents(detail.address, detail.startBlock);
        const member = detail.members.find((m) => m.account.toLowerCase() === account!.toLowerCase()) ?? null;
        return { detail, events, member, isOrganizer: detail.organizer.toLowerCase() === account!.toLowerCase() };
      }),
    );
  });
}

/** Detail + events for many groups (the platform-wide feed and explorer). */
export function useGroupsWithEvents(addresses: string[] | undefined): Query<{ detail: GroupDetail; events: IndexedLog[] }[]> {
  const ds = useDataSource();
  const key = addresses ? `many:${ds.kind}:${addresses.join(",")}` : null;
  return usePolling(
    key,
    () =>
      Promise.all(
        addresses!.map(async (a) => {
          const detail = await ds.getGroup(a);
          return { detail, events: await ds.getEvents(detail.address, detail.startBlock) };
        }),
      ),
    15_000,
  );
}

/** Client-derived notifications for the account, with unread tracking. */
export function useNotifications(account: string | null, now: number) {
  const portfolio = usePortfolio(account);
  const [seenTick, setSeenTick] = useState(0);
  useEffect(() => {
    const on = () => setSeenTick((x) => x + 1);
    window.addEventListener("chitchain:notifications-seen", on);
    return () => window.removeEventListener("chitchain:notifications-seen", on);
  }, []);
  // Recompute at most every 15 s of chain time (countdowns render on their own).
  const bucket = Math.floor(now / 15);
  const items = useMemo(
    () => (portfolio.data && account ? deriveNotifications(portfolio.data, account, bucket * 15) : undefined),
    [portfolio.data, account, bucket],
  );
  const seen = useMemo(() => (account ? readSeen(account) : new Set<string>()), [account, seenTick, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = items?.filter((n) => !seen.has(n.id)).length ?? 0;
  return { items, seen, unread, loading: portfolio.loading, error: portfolio.error };
}
