/**
 * Wallet nodes around a central smart-contract vault, with transaction
 * pulses flowing in (contributions) and one flowing out (the payout).
 * Pure SVG + CSS animations, so prefers-reduced-motion stops them.
 */
const NODES = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
  return { x: 260 + Math.cos(a) * 190, y: 210 + Math.sin(a) * 150, i };
});

export function HeroVisual() {
  return (
    <svg viewBox="0 0 520 420" className="h-auto w-full" role="img" aria-label="Eight member wallets connected to a central smart-contract vault">
      <defs>
        <radialGradient id="hv-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hv-vault" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-surface-3)" />
          <stop offset="100%" stopColor="var(--color-surface)" />
        </linearGradient>
        <linearGradient id="hv-stroke" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-primary-soft)" />
          <stop offset="100%" stopColor="var(--color-primary-strong)" />
        </linearGradient>
      </defs>
      <style>{`
        .hv-line { stroke-dasharray: 4 7; animation: hv-dash 2.4s linear infinite; }
        .hv-out { stroke-dasharray: 4 7; animation: hv-dash-rev 1.6s linear infinite; }
        .hv-pulse { animation: hv-pulse 3s ease-in-out infinite; transform-origin: center; transform-box: fill-box; }
        .hv-ring { animation: hv-ring 3.2s ease-out infinite; transform-origin: 260px 210px; }
        @keyframes hv-dash { to { stroke-dashoffset: -44; } }
        @keyframes hv-dash-rev { to { stroke-dashoffset: 44; } }
        @keyframes hv-pulse { 0%,100% { opacity: .55 } 50% { opacity: 1 } }
        @keyframes hv-ring { 0% { transform: scale(.85); opacity: .6 } 100% { transform: scale(1.35); opacity: 0 } }
      `}</style>
      <ellipse cx="260" cy="210" rx="210" ry="170" fill="url(#hv-glow)" />
      <ellipse cx="260" cy="210" rx="190" ry="150" fill="none" stroke="var(--color-line)" strokeDasharray="2 6" />
      {NODES.map((n) => (
        <line key={`l${n.i}`} x1={n.x} y1={n.y} x2="260" y2="210" stroke={n.i === 2 ? "var(--color-success)" : "var(--color-primary)"} strokeOpacity={n.i === 2 ? 0.9 : 0.45} strokeWidth="1.5" className={n.i === 2 ? "hv-out" : "hv-line"} style={{ animationDelay: `${n.i * 0.25}s` }} />
      ))}
      <circle cx="260" cy="210" r="62" fill="none" stroke="var(--color-primary)" strokeOpacity="0.4" className="hv-ring" />
      <g>
        <rect x="205" y="160" width="110" height="100" rx="24" fill="url(#hv-vault)" stroke="url(#hv-stroke)" strokeWidth="1.5" />
        <circle cx="260" cy="203" r="22" fill="none" stroke="url(#hv-stroke)" strokeWidth="2" />
        <circle cx="260" cy="203" r="5" fill="var(--color-primary-soft)" />
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <line key={deg} x1="260" y1="181" x2="260" y2="186" stroke="var(--color-primary-soft)" strokeWidth="2" strokeLinecap="round" transform={`rotate(${deg} 260 203)`} />
        ))}
        <text x="260" y="246" textAnchor="middle" fontSize="9" fill="var(--color-muted)" fontFamily="var(--font-display)" letterSpacing="0.8">
          SMART CONTRACT
        </text>
      </g>
      {NODES.map((n) => (
        <g key={`n${n.i}`} className="hv-pulse" style={{ animationDelay: `${n.i * 0.37}s` }}>
          <circle cx={n.x} cy={n.y} r="17" fill="var(--color-surface-2)" stroke={n.i === 2 ? "var(--color-success)" : "var(--color-line-strong)"} strokeWidth="1.5" />
          <rect x={n.x - 7} y={n.y - 5} width="14" height="10" rx="2.5" fill="none" stroke={n.i === 2 ? "var(--color-success)" : "var(--color-primary-soft)"} strokeWidth="1.5" />
          <circle cx={n.x + 3.5} cy={n.y} r="1.4" fill={n.i === 2 ? "var(--color-success)" : "var(--color-primary-soft)"} />
        </g>
      ))}
      <g transform={`translate(${NODES[2].x - 33} ${NODES[2].y + 24})`}>
        <rect width="66" height="22" rx="11" fill="var(--color-success)" fillOpacity="0.15" stroke="var(--color-success)" strokeOpacity="0.5" />
        <text x="33" y="15" textAnchor="middle" fontSize="10.5" fill="var(--color-success)" fontFamily="var(--font-display)">
          Payout
        </text>
      </g>
    </svg>
  );
}
