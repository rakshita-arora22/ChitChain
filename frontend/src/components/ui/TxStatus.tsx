import { CheckCircle2, ExternalLink, Loader2, PenLine, XCircle, Circle } from "lucide-react";
import { explorerTx } from "../../config/chains";
import { cn } from "../../lib/cn";

export type TxState = "idle" | "skipped" | "awaiting-signature" | "pending" | "confirmed" | "failed";

const TEXT: Record<TxState, string> = {
  idle: "Waiting",
  skipped: "Not needed",
  "awaiting-signature": "Confirm in your wallet…",
  pending: "Waiting for the block…",
  confirmed: "Confirmed",
  failed: "Failed",
};

/** One transaction's status line, with an explorer link once it has a hash. */
export function TxStatus({ label, state, hash, error }: { label: string; state: TxState; hash?: string; error?: string }) {
  const url = hash ? explorerTx(hash) : null;
  const Icon =
    state === "confirmed" || state === "skipped"
      ? CheckCircle2
      : state === "failed"
        ? XCircle
        : state === "awaiting-signature"
          ? PenLine
          : state === "pending"
            ? Loader2
            : Circle;
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-control px-3.5 py-3 hairline transition-colors",
        state === "awaiting-signature" || state === "pending" ? "border-primary/40 bg-primary/5" : "bg-surface-2/60",
        state === "failed" && "border-danger/40 bg-danger/5",
      )}
    >
      <Icon
        aria-hidden
        className={cn(
          "mt-0.5 size-[18px] shrink-0",
          (state === "confirmed" || state === "skipped") && "text-success",
          state === "failed" && "text-danger",
          state === "awaiting-signature" && "text-primary-soft",
          state === "pending" && "animate-spin text-primary-soft",
          state === "idle" && "text-subtle",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className={cn("text-[13px]", state === "failed" ? "text-danger" : "text-muted")}>{error && state === "failed" ? error : TEXT[state]}</p>
      </div>
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-primary-soft hover:underline">
          Explorer <ExternalLink className="size-3" />
        </a>
      )}
      {!url && hash && <span className="num mt-0.5 shrink-0 text-[12px] text-subtle">{hash.slice(0, 10)}…</span>}
    </div>
  );
}
