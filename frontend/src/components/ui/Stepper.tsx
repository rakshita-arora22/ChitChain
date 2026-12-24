import { Check, Loader2, X } from "lucide-react";
import { cn } from "../../lib/cn";

export type StepStatus = "upcoming" | "current" | "active" | "done" | "error";

export interface Step {
  label: string;
  description?: string;
  status: StepStatus;
}

/** Horizontal (wizard) or vertical (transaction steps) progress. */
export function Stepper({ steps, orientation = "horizontal", className }: { steps: Step[]; orientation?: "horizontal" | "vertical"; className?: string }) {
  if (orientation === "vertical") {
    return (
      <ol className={cn("space-y-0", className)}>
        {steps.map((s, i) => (
          <li key={s.label} className="relative flex gap-3 pb-5 last:pb-0">
            {i < steps.length - 1 && <span className={cn("absolute top-7 left-[13px] h-[calc(100%-1.5rem)] w-px", s.status === "done" ? "bg-success/50" : "bg-line-strong")} />}
            <StepDot status={s.status} index={i} />
            <div className="pt-0.5">
              <p className={cn("text-sm font-medium", s.status === "upcoming" ? "text-subtle" : "text-text")}>{s.label}</p>
              {s.description && <p className="mt-0.5 text-[13px] text-muted">{s.description}</p>}
            </div>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className={cn("flex items-center gap-2", className)}>
      {steps.map((s, i) => (
        <li key={s.label} className="flex min-w-0 flex-1 items-center gap-2">
          <StepDot status={s.status} index={i} />
          <span className={cn("hidden truncate text-[13px] font-medium sm:inline", s.status === "upcoming" ? "text-subtle" : "text-text")}>{s.label}</span>
          {i < steps.length - 1 && <span className={cn("mx-1 h-px flex-1", s.status === "done" ? "bg-primary/60" : "bg-line-strong")} />}
        </li>
      ))}
    </ol>
  );
}

function StepDot({ status, index }: { status: StepStatus; index: number }) {
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold ring-1 transition-colors",
        status === "done" && "bg-success/15 text-success ring-success/40",
        status === "error" && "bg-danger/15 text-danger ring-danger/40",
        (status === "current" || status === "active") && "bg-primary/15 text-primary-soft ring-primary/50",
        status === "upcoming" && "bg-surface-2 text-subtle ring-line-strong",
      )}
      aria-current={status === "current" || status === "active" ? "step" : undefined}
    >
      {status === "done" ? <Check className="size-3.5" /> : status === "error" ? <X className="size-3.5" /> : status === "active" ? <Loader2 className="size-3.5 animate-spin" /> : index + 1}
    </span>
  );
}
