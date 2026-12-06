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
        Spot something wrong in your details above? Describe the correction and your admin will be notified to fix it.
      </p>
      {state?.error && <Alert tone="error">{state.error}</Alert>}
      <TextAreaField
        label="What needs to be corrected?"
        name="message"
        required
        placeholder="e.g. My last name is misspelled, it should be ..."
      />
      <div className="flex justify-end">
        <SubmitButton pendingText="Sending…">Send to admin</SubmitButton>
      </div>
    </form>
  );
}
