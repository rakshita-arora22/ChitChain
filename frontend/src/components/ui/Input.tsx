import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../../lib/cn";

const control =
  "w-full rounded-control bg-surface-2 hairline px-3.5 text-sm text-text placeholder:text-subtle transition-colors outline-none hover:border-line-strong focus:border-primary/60 focus:ring-2 focus:ring-primary/20 disabled:opacity-50";

export interface FieldProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  /** Content inside the field on the right, e.g. "mUSDC". */
  trailing?: ReactNode;
  /** Icon inside the field on the left. */
  leading?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> & FieldProps>(function Input(
  { label, hint, error, trailing, leading, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={className}>
      {label && (
        <label htmlFor={inputId} className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-muted">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leading && <span className="pointer-events-none absolute left-3 text-subtle">{leading}</span>}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={!!error || undefined}
          aria-describedby={error || hint ? `${inputId}-msg` : undefined}
          className={cn(control, "h-10", !!leading && "pl-9", !!trailing && "pr-16", !!error && "border-danger/60 focus:border-danger focus:ring-danger/20")}
          {...rest}
        />
        {trailing && <span className="pointer-events-none absolute right-3 text-[13px] text-subtle">{trailing}</span>}
      </div>
      {(error || hint) && (
        <p id={`${inputId}-msg`} className={cn("mt-1.5 text-[12.5px]", error ? "text-danger" : "text-subtle")}>
          {error || hint}
        </p>
      )}
    </div>
  );
});

export function Select({ label, className, children, id, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={className}>
      {label && (
        <label htmlFor={selectId} className="mb-1.5 block text-[13px] font-medium text-muted">
          {label}
        </label>
      )}
      <div className="relative">
        <select id={selectId} className={cn(control, "h-10 appearance-none pr-9")} {...rest}>
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-subtle" />
      </div>
    </div>
  );
}
