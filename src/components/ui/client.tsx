"use client";

import { useFormStatus } from "react-dom";
import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { buttonClass, cn, Field } from "./index";

type FieldBase = { label: string; name: string; required?: boolean; error?: string; hint?: string; className?: string };

/** A password input with a show/hide toggle. */
export function PasswordField({
  label,
  name,
  required,
  error,
  hint,
  className,
  ...props
}: FieldBase & Omit<ComponentProps<"input">, "name" | "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} htmlFor={name} required={required} error={error} hint={hint} className={className}>
      <div className="relative">
        <input
          id={name}
          name={name}
          type={visible ? "text" : "password"}
          required={required}
          aria-invalid={!!error}
          className="control pr-10"
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          tabIndex={-1}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-slate-400 hover:text-slate-600"
          aria-label={visible ? "Hide password" : "Show password"}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </Field>
  );
}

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
