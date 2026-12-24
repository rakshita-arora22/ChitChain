import { cn } from "../../lib/cn";

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
      <defs>
        <linearGradient id="cc-g" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--color-primary-soft)" />
          <stop offset="1" stopColor="var(--color-primary-strong)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="var(--color-surface-2)" />
      <path d="M10.5 11.5a6 6 0 0 1 9.9-1.6M21.5 20.5a6 6 0 0 1-9.9 1.6" stroke="url(#cc-g)" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="21.6" cy="10.6" r="2.2" fill="var(--color-success)" />
      <circle cx="10.4" cy="21.4" r="2.2" fill="var(--color-primary)" />
    </svg>
  );
}

export function Logo({ collapsed, className }: { collapsed?: boolean; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      {!collapsed && <span className="font-display text-[17px] font-semibold tracking-tight">ChitChain</span>}
    </span>
  );
}
