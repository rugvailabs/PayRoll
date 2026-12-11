"use client";

import { createPortal, useFormStatus } from "react-dom";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, AlertTriangle, CheckCircle2, Eye, EyeOff, Info, X } from "lucide-react";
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
  onBeforeArm,
  active,
  ...props
}: ComponentProps<"button"> & {
  pendingText?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success" | "warning";
  size?: "sm" | "md" | "lg";
  /** When set, the first click asks for confirmation inline before submitting. */
  confirm?: string;
  /**
   * Runs synchronously on the first click of a `confirm` button, before the confirmation
   * popup opens. Return false to block it — e.g. to run custom validation and show an inline
   * error message instead of letting the native "Please fill out this field" tooltip fire
   * later on the hidden Confirm submit (which only happens after the user has already
   * committed to confirming).
   */
  onBeforeArm?: () => boolean;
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
          if (onBeforeArm && !onBeforeArm()) return;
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

/* ---------------- Toasts ---------------- */

type Tone = "success" | "error" | "warning" | "info";
type ToastMsg = { id: number; tone: Tone; message: string };

const TOAST_DURATION_MS = 3000;

const TONE_CLASS: Record<Tone, string> = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  error: "border-red-200 bg-red-50 text-red-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  info: "border-brand-100 bg-brand-50 text-brand-800",
};
const TONE_ICON: Record<Tone, typeof CheckCircle2> = { success: CheckCircle2, error: AlertCircle, warning: AlertTriangle, info: Info };

const ToastContext = createContext<{ push: (tone: Tone, message: string) => void } | null>(null);
let nextToastId = 1;

/** Mount once near the app root. Renders a stack of auto-dismissing toasts into a portal. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  // Portal must not render during SSR/the first client render (which has to match the server's
  // HTML) — gating on a post-mount effect, not `typeof document`, avoids a hydration mismatch.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const remove = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (tone: Tone, message: string) => {
      const id = nextToastId++;
      setToasts((t) => [...t, { id, tone, message }]);
      setTimeout(() => remove(id), TOAST_DURATION_MS);
    },
    [remove],
  );

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      {mounted &&
        createPortal(
          <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6">
            {toasts.map((t) => {
              const Icon = TONE_ICON[t.tone];
              return (
                <div
                  key={t.id}
                  role="status"
                  className={cn(
                    "pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-lg border py-3 pl-3.5 pr-3 text-sm shadow-lg motion-safe:animate-[toast-in_0.2s_ease-out]",
                    TONE_CLASS[t.tone],
                  )}
                >
                  <Icon size={17} className="mt-0.5 shrink-0" />
                  <p className="flex-1">{t.message}</p>
                  <button type="button" aria-label="Dismiss" onClick={() => remove(t.id)} className="shrink-0 rounded p-0.5 opacity-60 hover:opacity-100">
                    <X size={14} />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return {
    success: (message: string) => ctx.push("success", message),
    error: (message: string) => ctx.push("error", message),
    warning: (message: string) => ctx.push("warning", message),
    info: (message: string) => ctx.push("info", message),
  };
}

/** Fires a toast whenever a useActionState result changes to a new ok/error message. */
export function useActionToast(state: { ok?: string; error?: string } | undefined) {
  const toast = useToast();
  const seen = useRef<typeof state>(undefined);
  useEffect(() => {
    if (state && state !== seen.current) {
      if (state.error) toast.error(state.error);
      else if (state.ok) toast.success(state.ok);
    }
    seen.current = state;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}

/**
 * Fires a fixed list of toasts once on mount (for messages a server component already resolved from
 * search params), then strips those params from the URL so a refresh or back-navigation can't replay them.
 */
export function ToastFire({ toasts, clearParams }: { toasts: { tone: Tone; message: string }[]; clearParams: string[] }) {
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    toasts.forEach((t) => toast[t.tone](t.message));
    const next = new URLSearchParams(searchParams.toString());
    clearParams.forEach((k) => next.delete(k));
    router.replace(next.toString() ? `${pathname}?${next}` : pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
