"use client";

import { useActionState } from "react";
import { Alert, TextAreaField } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { requestCorrectionAction, type CorrectionFormState } from "./actions";

export function RequestCorrection() {
  const [state, action] = useActionState<CorrectionFormState, FormData>(requestCorrectionAction, undefined);

  if (state?.ok) {
    return <Alert tone="success">{state.ok}</Alert>;
  }

  return (
    <form action={action} className="space-y-3">
      <p className="text-sm text-slate-500">
        Pay rate, bank details, employee ID, status, and anything under Employment (job title, department,
        employment type, classification, reporting manager, payroll/worker ID) can only be changed by your
        admin. Describe what&apos;s wrong and they&apos;ll be notified.
      </p>
      {state?.error && <Alert tone="error">{state.error}</Alert>}
      <TextAreaField
        label="What needs to be corrected?"
        name="message"
        required
        placeholder="e.g. My bank account on file is outdated..."
      />
      <div className="flex justify-end">
        <SubmitButton pendingText="Sending…">Send to admin</SubmitButton>
      </div>
    </form>
  );
}
