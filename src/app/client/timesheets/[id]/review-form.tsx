"use client";

import { useActionState, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Alert, Card, CardHeader } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { clientReviewAction, type ClientState } from "../../actions";

export function ClientReviewForm({ id }: { id: string }) {
  const [state, action] = useActionState<ClientState, FormData>(clientReviewAction, undefined);
  const [clickedDecision, setClickedDecision] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // See (app)/timesheets/editor.tsx: a clicked submit button's name/value isn't reliably in the
  // FormData for the very first submission of an action, so drive it from a controlled hidden field.
  const submitWithDecision = (e: React.MouseEvent<HTMLButtonElement>, decision: string) => {
    e.preventDefault();
    flushSync(() => setClickedDecision(decision));
    formRef.current?.requestSubmit();
  };
  if (state?.ok) {
    return (
      <Card className="mb-6 border-emerald-200">
        <div className="p-5"><Alert tone="success">{state.ok}</Alert></div>
      </Card>
    );
  }
  return (
    <Card className="mb-6 border-brand-200">
      <CardHeader title="Your approval" subtitle="Please confirm the hours below are correct." />
      <form ref={formRef} action={action} className="space-y-3 p-5">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value={clickedDecision ?? ""} readOnly />
        {state?.error && <Alert tone="error">{state.error}</Alert>}
        <textarea name="reviewNote" placeholder="Comment (required if rejecting)" className="control min-h-16" />
        <div className="flex flex-wrap gap-2">
          <SubmitButton active={clickedDecision === "approve"} onClick={(e) => submitWithDecision(e, "approve")} variant="success" pendingText="Approving…" confirm="Approve these hours? This confirms them for billing.">Approve hours</SubmitButton>
          <SubmitButton active={clickedDecision === "reject"} onClick={(e) => submitWithDecision(e, "reject")} variant="danger" pendingText="Rejecting…" confirm="Reject these hours? Add a comment so the employee knows what to fix.">Reject</SubmitButton>
        </div>
      </form>
    </Card>
  );
}
