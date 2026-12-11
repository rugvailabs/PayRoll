"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Alert, TextField } from "@/components/ui";
import { PasswordField, SubmitButton } from "@/components/ui/client";
import {
  changePasswordAction,
  loginAction,
  requestPasswordResetAction,
  setPasswordAction,
  signupAction,
  type FormState,
} from "./actions";

const PORTALS = [
  { key: "admin", label: "Admin", title: "Admin & staff sign in", hint: "Manage employees, clients, timesheets and invoices." },
  { key: "employee", label: "Employee", title: "Employee sign in", hint: "Submit timesheets for approval." },
] as const;

export function LoginForm({ next, initialPortal, inactive }: { next?: string; initialPortal?: string; inactive?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(loginAction, undefined);
  const [portal, setPortal] = useState<string>(PORTALS.some((p) => p.key === initialPortal) ? initialPortal! : "admin");
  const current = PORTALS.find((p) => p.key === portal)!;
  return (
    <>
      <div className="mb-8 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1" role="tablist">
        {PORTALS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={portal === p.key}
            onClick={() => setPortal(p.key)}
            className={
              "rounded-lg py-2 text-[13px] font-semibold transition " +
              (portal === p.key ? "bg-white text-slate-900 shadow-[0_1px_3px_rgba(16,24,40,0.12)] ring-1 ring-slate-200" : "text-slate-500 hover:text-slate-800")
            }
          >
            {p.label}
          </button>
        ))}
      </div>
      <h1 className="text-[26px] font-semibold tracking-tight text-slate-900">{current.title}</h1>
      <p className="mb-7 mt-1.5 text-sm text-slate-500">{current.hint}</p>
      <form action={action} className="space-y-4">
        {inactive && !state && <Alert tone="warning">Your access is disabled. Contact the administrator.</Alert>}
        {state?.error && <Alert tone="error">{state.error}</Alert>}
        <input type="hidden" name="next" value={next ?? ""} />
        <input type="hidden" name="portal" value={portal} />
        <TextField label="Email" name="email" type="email" autoComplete="email" required autoFocus defaultValue={state?.values?.email} />
        <div>
          <PasswordField label="Password" name="password" autoComplete="current-password" required />
          <p className="mt-1.5 text-right">
            <Link href={`/forgot-password?portal=${portal}`} className="text-xs font-medium text-brand-600 hover:underline">
              Forgot password?
            </Link>
          </p>
        </div>
        <TextField
          label="Company code"
          name="company"
          placeholder="Optional"
          hint="Only needed if your email is used by more than one company."
          error={state?.fieldErrors?.company}
          defaultValue={state?.values?.company}
        />
        <SubmitButton className="w-full" size="lg" pendingText="Signing in…">
          Sign in as {current.label.toLowerCase()}
        </SubmitButton>
        {portal === "admin" ? (
          <p className="text-center text-sm text-slate-500">
            New organization?{" "}
            <Link href="/signup" className="font-medium text-brand-600 hover:underline">Create an account</Link>
          </p>
        ) : (
          <p className="text-center text-sm text-slate-500">
            No login yet? Your administrator sends you an invite by email.
          </p>
        )}
      </form>
    </>
  );
}

export function SignupForm() {
  const [state, action] = useActionState<FormState, FormData>(signupAction, undefined);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4">
      {state?.error && <Alert tone="error">{state.error}</Alert>}
      <TextField label="Company name" name="orgName" required error={fe.orgName} autoFocus defaultValue={state?.values?.orgName} />
      <TextField label="Your full name" name="name" required error={fe.name} defaultValue={state?.values?.name} />
      <TextField label="Work email" name="email" type="email" required error={fe.email} defaultValue={state?.values?.email} />
      <PasswordField
        label="Password"
        name="password"
        required
        error={fe.password}
        hint="At least 8 characters with letters and numbers."
      />
      <SubmitButton className="w-full" size="lg" pendingText="Creating…">
        Create organization
      </SubmitButton>
      <p className="text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-brand-600 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export function SetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState<FormState, FormData>(setPasswordAction, undefined);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4">
      {state?.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="token" value={token} />
      <PasswordField label="New password" name="password" required error={fe.password} autoFocus
        hint="At least 8 characters with letters and numbers." />
      <PasswordField label="Confirm password" name="confirm" required error={fe.confirm} />
      <SubmitButton className="w-full" size="lg">Set password &amp; sign in</SubmitButton>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(changePasswordAction, undefined);
  const fe = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4">
      {state?.error && <Alert tone="error">{state.error}</Alert>}
      <PasswordField label="Current / temporary password" name="current" required error={fe.current} autoFocus />
      <PasswordField label="New password" name="password" required error={fe.password}
        hint="At least 8 characters with letters and numbers." />
      <PasswordField label="Confirm new password" name="confirm" required error={fe.confirm} />
      <SubmitButton className="w-full" size="lg">Update password</SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm({ portal }: { portal?: string }) {
  const [state, action] = useActionState<FormState, FormData>(requestPasswordResetAction, undefined);
  const fe = state?.fieldErrors ?? {};
  const backHref = portal ? `/login?portal=${portal}` : "/login";

  if (state?.ok) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Check your email</h1>
        <div className="mt-6">
          <Alert tone="success">{state.ok}</Alert>
        </div>
        <p className="mt-6 text-center text-sm text-slate-500">
          <Link href={backHref} className="font-medium text-brand-600 hover:underline">Back to sign in</Link>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Reset your password</h1>
      <p className="mb-7 mt-1.5 text-sm text-slate-500">Enter your account email and we&apos;ll send you a link to reset it.</p>
      <form action={action} className="space-y-4">
        {state?.error && <Alert tone="error">{state.error}</Alert>}
        <TextField label="Email" name="email" type="email" autoComplete="email" required autoFocus defaultValue={state?.values?.email} />
        <TextField
          label="Company code"
          name="company"
          placeholder="Optional"
          hint="If your email is used at more than one company, we'll send a reset link for each — enter a code here only to limit it to one."
          error={fe.company}
          defaultValue={state?.values?.company}
        />
        <SubmitButton className="w-full" size="lg" pendingText="Sending…">Send reset link</SubmitButton>
        <p className="text-center text-sm text-slate-500">
          <Link href={backHref} className="font-medium text-brand-600 hover:underline">Back to sign in</Link>
        </p>
      </form>
    </>
  );
}
