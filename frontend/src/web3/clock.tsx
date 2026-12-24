import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { withRead } from "./provider";
import { DEMO_MODE } from "../settings";
import { TARGET_CHAIN } from "../config/chains";

/**
 * Chain-synced clock. Countdowns use the chain's latest block timestamp, not
 * the local clock alone: each poll measures (block time - local time) and the
 * UI adds that offset. Samples from an idle chain (block older than 30s, e.g.
 * a local node with no traffic) are ignored, since the next block will be
 * stamped with the current time anyway.
 *
 * On the local Hardhat chain the "pending" block is used instead: it carries
 * the timestamp the next transaction will actually get, including any time
 * jump from evm_increaseTime (dev-scenario uses one), which an idle latest
 * block can't show.
 */
const LOCAL = TARGET_CHAIN.id === 31337;
interface Clock {
  offset: number; // seconds to add to local time
  lastSync: number | null;
}

const ClockContext = createContext<Clock>({ offset: 0, lastSync: null });
const SYNC_MS = 10_000;

export function ChainClockProvider({ children }: { children: ReactNode }) {
  const [clock, setClock] = useState<Clock>({ offset: 0, lastSync: null });
  useEffect(() => {
    if (DEMO_MODE) return; // sample data uses the local clock; no RPC calls at all
    let stop = false;
    const sync = async () => {
      try {
        const t0 = Date.now() / 1000;
        if (LOCAL) {
          const pending = await withRead((p) => p.send("eth_getBlockByNumber", ["pending", false])).catch(() => null);
          const t1 = Date.now() / 1000;
          if (stop) return;
          if (pending?.timestamp) {
            setClock({ offset: Number(pending.timestamp) - (t0 + t1) / 2, lastSync: Date.now() });
            return;
          }
        }
        const block = await withRead((p) => p.getBlock("latest"));
        const t1 = Date.now() / 1000;
        if (!block || stop) return;
        const local = (t0 + t1) / 2;
        const offset = block.timestamp - local;
        if (offset > -30) setClock({ offset, lastSync: Date.now() });
        else setClock((c) => ({ ...c, lastSync: Date.now() }));
      } catch {
        /* keep the previous offset */
      }
    };
    sync();
    const id = setInterval(sync, SYNC_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, []);
  return <ClockContext.Provider value={clock}>{children}</ClockContext.Provider>;
}

/** Current chain time in unix seconds, re-rendering every `tickMs`. */
export function useChainNow(tickMs = 1000): number {
  const { offset } = useContext(ClockContext);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000 + offset));
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000 + offset));
    tick();
    const id = setInterval(tick, tickMs);
    return () => clearInterval(id);
  }, [offset, tickMs]);
  return now;
}

export function useClockStatus() {
  return useContext(ClockContext);
}
