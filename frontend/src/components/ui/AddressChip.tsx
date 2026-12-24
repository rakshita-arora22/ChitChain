import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { explorerAddress } from "../../config/chains";
import { cn } from "../../lib/cn";
import { Avatar } from "./Avatar";

export function shortAddress(a: string, chars = 4): string {
  return a.length > 2 * chars + 2 ? `${a.slice(0, chars + 2)}…${a.slice(-chars)}` : a;
}

/** Shortened address with copy and explorer link. */
export function AddressChip({
  address,
  label,
  avatar = true,
  copy = true,
  link = true,
  you,
  className,
}: {
  address: string;
  label?: string;
  avatar?: boolean;
  copy?: boolean;
  link?: boolean;
  /** Show a "You" tag. */
  you?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const url = link ? explorerAddress(address) : null;
  const doCopy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      {avatar && <Avatar address={address} size={20} />}
      <span className="num truncate text-[13px] text-text" title={address}>
        {label ?? shortAddress(address)}
      </span>
      {you && <span className="rounded-md bg-primary/15 px-1.5 text-[11px] font-medium text-primary-soft">You</span>}
      {copy && (
        <button type="button" onClick={doCopy} aria-label="Copy address" className="text-subtle transition-colors hover:text-text">
          {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
        </button>
      )}
      {url && (
        <a href={url} target="_blank" rel="noreferrer" aria-label="View on explorer" className="text-subtle transition-colors hover:text-text">
          <ExternalLink className="size-3.5" />
        </a>
      )}
    </span>
  );
}
