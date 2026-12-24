import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "../../lib/cn";

const HEX = "0123456789abcdef";
const rnd = () => HEX[Math.floor(Math.random() * 16)] + HEX[Math.floor(Math.random() * 16)];

/** The 32 commitment bytes "resolving" one by one, as the hash is computed locally. */
export function HashVisual({ hash, className }: { hash: string; className?: string }) {
  const reduce = useReducedMotion();
  const bytes = hash.replace(/^0x/, "").match(/.{2}/g) ?? [];
  const [shown, setShown] = useState<string[]>(() => (reduce ? bytes : bytes.map(rnd)));
  useEffect(() => {
    if (reduce) {
      setShown(bytes);
      return;
    }
    const start = performance.now();
    const id = setInterval(() => {
      const t = performance.now() - start;
      const settled = Math.floor(t / 28);
      setShown(bytes.map((b, i) => (i < settled ? b : rnd())));
      if (settled >= bytes.length) clearInterval(id);
    }, 40);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, reduce]);
  return (
    <div className={cn("rounded-control bg-bg-deep/70 p-3 hairline", className)} aria-label={`Commitment hash ${hash}`}>
      <div className="grid grid-cols-8 gap-1 sm:grid-cols-16">
        {shown.map((b, i) => (
          <span key={i} className={cn("num rounded-md py-1 text-center text-[11.5px] transition-colors", b === bytes[i] ? "bg-primary/12 text-primary-soft" : "bg-surface-2 text-subtle")}>
            {b}
          </span>
        ))}
      </div>
    </div>
  );
}
