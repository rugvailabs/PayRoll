"use client";

import { useActionState, useState } from "react";
import { Alert, Card, Field, FormSection, SelectField, TextField } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { createStaffAction, type StaffState } from "./actions";
import { TempPasswordBox } from "../employees/temp-password";

const STAFF_ROLES = [
  { value: "MANAGER", label: "Manager" },
  { value: "ACCOUNTANT", label: "Accountant" },
  { value: "ADMIN", label: "Administrator" },
];

export function AddStaffForm() {
  const [state, action] = useActionState<StaffState, FormData>(createStaffAction, undefined);
  const [open, setOpen] = useState(false);
  const fe = state?.fieldErrors ?? {};
  const d = (k: string) => state?.values?.[k] ?? "";

  return (
    <div className="mb-6">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-9 items-center rounded-lg bg-brand-600 px-3.5 text-sm font-medium text-white shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition hover:bg-brand-700"
        >
          + Add staff
        </button>
      ) : (
        <Card>
        <FormSection title="Add staff" description="Creates a portal login for internal staff — not a client-placed employee, so no placement is needed.">
          <form action={action} className="contents">
            {state?.error && (
              <div className="sm:col-span-2 xl:col-span-3">
                <Alert tone="error">{state.error}</Alert>
              </div>
            )}
            {state?.tempPassword && (
              <div className="sm:col-span-2 xl:col-span-3">
                <TempPasswordBox password={state.tempPassword} />
              </div>
            )}
            <TextField label="Name" name="name" required defaultValue={d("name")} error={fe.name} />
            <TextField label="Email" name="email" type="email" required defaultValue={d("email")} error={fe.email} />
            <SelectField label="System role" name="role" options={STAFF_ROLES} defaultValue={d("role")} error={fe.role} />
            <Field label="How to deliver credentials" className="sm:col-span-2 xl:col-span-3">
              <div className="space-y-2 text-sm">
                {[
                  ["INVITE", "Email a secure “set your password” link", "Recommended"],
                  ["TEMP_EMAIL", "Email a temporary password", "Also shown to you once"],
                  ["TEMP_MANUAL", "Don’t email. Show me a temporary password to share manually", ""],
                ].map(([v, l, h]) => (
                  <label key={v} className="flex items-start gap-2">
                    <input type="radio" name="credentialMode" value={v} defaultChecked={v === "INVITE"} className="mt-0.5 accent-brand-600" />
                    <span>
                      {l}
                      {h && <span className="ml-1.5 text-xs text-slate-500">{h}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </Field>
            <div className="flex gap-2 sm:col-span-2 xl:col-span-3">
              <SubmitButton pendingText="Creating…">Create staff login</SubmitButton>
              <button type="button" onClick={() => setOpen(false)} className="inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium text-slate-600 hover:bg-slate-50">
                Cancel
              </button>
            </div>
          </form>
        </FormSection>
        </Card>
      )}
    </div>
  );
}
