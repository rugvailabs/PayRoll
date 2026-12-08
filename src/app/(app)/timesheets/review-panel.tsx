"use client";

import { useActionState, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Alert, Card, CardHeader } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { raiseAction, reviewTimesheetAction, type TsState } from "./actions";

export function ReviewPanel({ id, status, locked, canRaise }: { id: string; status: string; locked: boolean; canRaise: boolean }) {
  const [state, action] = useActionState<TsState, FormData>(reviewTimesheetAction, undefined);
  const [clickedDecision, setClickedDecision] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // See editor.tsx: a clicked submit button's name/value isn't reliably in the FormData for the
  // very first submission of an action, so drive it from a controlled hidden field instead.
  const submitWithDecision = (e: React.MouseEvent<HTMLButtonElement>, decision: string) => {
    e.preventDefault();
    flushSync(() => setClickedDecision(decision));
    formRef.current?.requestSubmit();
  };
  return (
    <Card className="mb-6 border-brand-200">
      <CardHeader title="Review" subtitle={status === "SUBMITTED" ? "Check the hours against the attached client-approved sheet." : undefined} />
      <form ref={formRef} action={action} className="space-y-3 p-5">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="decision" value={clickedDecision ?? ""} readOnly />
        {state?.error && <Alert tone="error">{state.error}</Alert>}
        {state?.ok && <Alert tone="success">{state.ok}</Alert>}
        {status === "SUBMITTED" && (
          <>
            <textarea name="reviewNote" placeholder="Note to employee (required when rejecting)" className="control min-h-16" />
            <div className="flex flex-wrap gap-2">
              <SubmitButton active={clickedDecision === "approve"} onClick={(e) => submitWithDecision(e, "approve")} variant="success" pendingText="Approving…" confirm="Approve this timesheet?">Approve</SubmitButton>
              <SubmitButton active={clickedDecision === "reject"} onClick={(e) => submitWithDecision(e, "reject")} variant="danger" pendingText="Rejecting…" confirm="Reject this timesheet? The employee will need to fix and resubmit it.">Reject</SubmitButton>
            </div>
          </>
        )}
        {status === "APPROVED" && (
          locked ? (
            <p className="text-sm text-slate-600">Approved and already included on an invoice.</p>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-slate-600">Approved. Ready to invoice and pay.</p>
              <SubmitButton onClick={(e) => submitWithDecision(e, "reopen")} variant="secondary" size="sm" confirm="Move back to draft?">Reopen</SubmitButton>
            </div>
          )
        )}
      </form>
      {status === "APPROVED" && !locked && canRaise && (
        <form action={raiseAction} className="border-t border-slate-100 px-5 py-4">
          <input type="hidden" name="ids" value={id} />
          <SubmitButton className="w-full" pendingText="Raising…" confirm="Raise an invoice for this timesheet?">Raise invoice</SubmitButton>
        </form>
      )}
    </Card>
  );
}
