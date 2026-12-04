"use client";

import { useFormStatus } from "react-dom";
import { useState, type ComponentProps } from "react";
import { buttonClass, cn } from "./index";

export function SubmitButton({
  children,
  pendingText = "Saving…",
  variant = "primary",
  size = "md",
  className,
  confirm,
  active,
  ...props
}: ComponentProps<"button"> & {
  pendingText?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success" | "warning";
  size?: "sm" | "md" | "lg";
  /** When set, the first click asks for confirmation inline before submitting. */
  confirm?: string;
  /**
   * When a form has multiple submit buttons, `useFormStatus` reports `pending`
   * for all of them at once. Pass `active={false}` on the buttons that were NOT
   * the one clicked so only the actually-submitting button shows its spinner;
   * every button still gets disabled while the form is pending.
   */
  active?: boolean;
}) {
  const { pending } = useFormStatus();
  const showPending = pending && active !== false;
  const [armed, setArmed] = useState(false);
  const cls = cn(buttonClass(variant, size), className);
  const spinner = <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />;

  if (!confirm) {
    return (
      <button type="submit" disabled={pending || props.disabled} className={cls} {...props}>
        {showPending && spinner}
        {showPending ? pendingText : children}
      </button>
    );
  }
  if (!armed) {
    return (
      <button type="button" className={cls} onClick={() => setArmed(true)}>
        {children}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      {!showPending && <span className="text-xs text-slate-600">{confirm}</span>}
      <button type="submit" disabled={pending || props.disabled} className={cls} {...props}>
        {showPending && spinner}
        {showPending ? pendingText : "Confirm"}
      </button>
      {!showPending && (
        <button type="button" className={buttonClass("ghost", size)} onClick={() => setArmed(false)}>
          Cancel
        </button>
      )}
    </span>
  );
}
