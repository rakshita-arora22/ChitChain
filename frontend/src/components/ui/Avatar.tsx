import { cn } from "../../lib/cn";

/** Deterministic two-colour gradient from an address. */
export function gradientFor(address: string): string {
  const hex = address.toLowerCase().replace(/^0x/, "").padEnd(12, "0");
  const h1 = parseInt(hex.slice(0, 4), 16) % 360;
  const h2 = (h1 + 40 + (parseInt(hex.slice(4, 6), 16) % 120)) % 360;
  const angle = parseInt(hex.slice(6, 8), 16) % 360;
  return `linear-gradient(${angle}deg, hsl(${h1} 78% 64%), hsl(${h2} 72% 52%))`;
}

export function Avatar({ address, size = 28, className }: { address: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block shrink-0 rounded-full ring-1 ring-white/10", className)}
      style={{ width: size, height: size, background: gradientFor(address) }}
    />
  );
}
