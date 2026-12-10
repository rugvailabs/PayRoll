"use client";

import { createPortal } from "react-dom";
import { useActionState, useState } from "react";
import { Alert, buttonClass, SelectField } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { manageStaffAction, type StaffState } from "./actions";
import { TempPasswordBox } from "../employees/temp-password";

const ROLE_OPTIONS = [
  { value: "EMPLOYEE", label: "Employee" },
  { value: "MANAGER", label: "Manager" },
  { value: "ACCOUNTANT", label: "Accountant" },
  { value: "ADMIN", label: "Administrator" },
];

export function StaffRowActions({
  userId,
  role,
  isActive,
  isSelf,
}: {
  userId: string;
  role: string;
  isActive: boolean;
  isSelf: boolean;
}) {
  const [state, action] = useActionState<StaffState, FormData>(manageStaffAction, undefined);
  const [open, setOpen] = useState(false);

  const op = (name: string, label: string, variant: "secondary" | "danger" | "success" = "secondary", confirm?: string) => (
    <form action={action}>
      <input type="hidden" name="id" value={userId} />
      <input type="hidden" name="op" value={name} />
      <SubmitButton variant={variant} size="sm" className="w-full" pendingText="Working…" confirm={confirm}>
        {label}
      </SubmitButton>
    </form>
  );

  return (
    <>
      <button type="button" className="text-sm font-medium text-brand-600 hover:text-brand-700" onClick={() => setOpen(true)}>
        Manage
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setOpen(false)}>
            <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              {state?.error && <Alert tone="error">{state.error}</Alert>}
              {state?.ok && <Alert tone="success">{state.ok}</Alert>}
              {state?.tempPassword && <TempPasswordBox password={state.tempPassword} />}

              {isActive && (
                <div className="grid gap-2">
                  {op("invite", "Resend invite email")}
                  {op("temp-email", "Email new temporary password", "secondary", "Reset password?")}
                  {op("temp-manual", "Generate password to share manually", "secondary", "Reset password?")}
                </div>
              )}

              <form action={action} className="flex items-end gap-2">
                <input type="hidden" name="id" value={userId} />
                <input type="hidden" name="op" value="role" />
                <SelectField label="Role" name="role" options={ROLE_OPTIONS} placeholder={false} defaultValue={role} className="flex-1" disabled={isSelf} />
                {!isSelf && <SubmitButton size="md" variant="secondary">Update</SubmitButton>}
              </form>

              {!isSelf &&
                (isActive ? op("disable", "Disable login", "danger", "Disable access?") : op("enable", "Enable login", "success"))}

              <button type="button" onClick={() => setOpen(false)} className={buttonClass("ghost", "sm") + " w-full justify-center"}>
                Close
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
