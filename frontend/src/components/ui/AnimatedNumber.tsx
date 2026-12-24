import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { formatUSDC, type FormatOptions } from "../../lib/money";

/**
 * Counts from the previous value to the new one. Interpolation stays in
 * bigint (value = from + (to - from) * k / 1000), so displayed money is
 * never a floating-point approximation.
 */
export function AnimatedAmount({ value, durationMs = 900, ...opts }: { value: bigint; durationMs?: number } & FormatOptions) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(0n);
  useEffect(() => {
    if (reduce) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const k = BigInt(Math.round(eased * 1000));
      setShown(a + ((value - a) * k) / 1000n);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs, reduce]);
  return <span className="num">{formatUSDC(shown, opts)}</span>;
}

/** Same for plain counts (members, rounds). */
export function AnimatedCount({ value, durationMs = 700 }: { value: number; durationMs?: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (reduce) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / durationMs);
      setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs, reduce]);
  return <span className="num">{shown.toLocaleString()}</span>;
}
