import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ExternalLink, Info, X, XCircle, AlertTriangle } from "lucide-react";
import { cn } from "../../lib/cn";

export type ToastTone = "success" | "error" | "info" | "warning";

export interface ToastInput {
  tone?: ToastTone;
  title: string;
  message?: string;
  link?: { href: string; label: string };
  /** ms; 0 keeps it until dismissed. Default 6000. */
  duration?: number;
}

interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<{ push(t: ToastInput): void } | null>(null);
const ICONS = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle };
const TONES = { success: "text-success", error: "text-danger", info: "text-info", warning: "text-warning" };

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (t: ToastInput) => {
      const id = nextId++;
      setItems((xs) => [...xs.slice(-3), { ...t, id }]);
      const d = t.duration ?? 6000;
      if (d > 0) setTimeout(() => dismiss(id), d);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:bottom-4 sm:right-4 sm:left-auto sm:items-end">
        <AnimatePresence initial={false}>
          {items.map((t) => {
            const Icon = ICONS[t.tone ?? "info"];
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24, transition: { duration: 0.15 } }}
                className="glass pointer-events-auto flex w-full max-w-sm gap-3 rounded-card p-4 shadow-raised hairline"
                role="status"
              >
                <Icon className={cn("mt-0.5 size-5 shrink-0", TONES[t.tone ?? "info"])} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{t.title}</p>
                  {t.message && <p className="mt-0.5 break-words text-[13px] text-muted">{t.message}</p>}
                  {t.link && (
                    <a href={t.link.href} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[13px] font-medium text-primary-soft hover:underline">
                      {t.link.label} <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
                <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="self-start rounded p-0.5 text-subtle hover:text-text">
                  <X className="size-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast outside ToastProvider");
  return ctx;
}
