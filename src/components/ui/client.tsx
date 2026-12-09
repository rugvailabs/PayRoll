"use client";

import { createPortal, useFormStatus } from "react-dom";
import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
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
  const [formId, setFormId] = useState<string | undefined>(undefined);
  const wasPending = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const autoId = useId();
  const cls = cn(buttonClass(variant, size), className);
  const spinner = <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />;

  // Once a confirmed submission finishes (success or error), close the popup automatically.
  useEffect(() => {
    if (wasPending.current && !pending) setArmed(false);
    wasPending.current = pending;
  }, [pending]);

  if (!confirm) {
    return (
      <button type="submit" disabled={pending || props.disabled} className={cls} {...props}>
        {showPending && spinner}
        {showPending ? pendingText : children}
      </button>
    );
  }
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={cls}
        disabled={props.disabled}
        onClick={() => {
          // The portal below renders outside the <form>'s DOM subtree, so the Confirm button
          // can't submit it via ancestry — give the form a stable id and reference it with
          // `form={id}`, which keeps it a real native submitter (formAction overrides included).
          // Deliberately uses getAttribute/setAttribute, not the `.id` property: a form with a
          // child input named "id" (the common `<input name="id" value={...}>` pattern used all
          // over this app) shadows HTMLFormElement's own `.id` property with that input element.
          const form = triggerRef.current?.closest("form");
          let id = form?.getAttribute("id");
          if (form && !id) {
            id = `sb-${autoId}`;
            form.setAttribute("id", id);
          }
          setFormId(id ?? undefined);
          setArmed(true);
        }}
      >
        {children}
      </button>
      {armed &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={() => setArmed(false)}
          >
            <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <p className="text-sm text-slate-700">{confirm}</p>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className={buttonClass("ghost", size)} onClick={() => setArmed(false)}>
                  Cancel
                </button>
                <button {...props} form={formId} type="submit" disabled={pending || props.disabled} className={cls}>
                  {showPending && spinner}
                  {showPending ? pendingText : "Confirm"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
