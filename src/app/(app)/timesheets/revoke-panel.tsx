"use client";

import { useActionState } from "react";
import { Alert, Card, CardHeader } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { reviewTimesheetAction, type TsState } from "./actions";

/** Lets the owning employee pull back their own still-pending submission so they can fix and resubmit it. */
export function RevokePanel({ id }: { id: string }) {
  const [state, action] = useActionState<TsState, FormData>(reviewTimesheetAction, undefined);
  return (
    <Card className="mb-6 border-brand-200">
      <CardHeader title="Submitted" subtitle="Waiting for approval. You can withdraw it to make changes." />
      <form action={action} className="space-y-3 p-5">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value="reopen" />
        {state?.error && <Alert tone="error">{state.error}</Alert>}
        {state?.ok && <Alert tone="success">{state.ok}</Alert>}
        <SubmitButton variant="secondary" pendingText="Withdrawing…" confirm="Withdraw this submission?">
          Withdraw &amp; edit
        </SubmitButton>
      </form>
    </Card>
  );
}
