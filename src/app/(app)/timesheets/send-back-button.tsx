"use client";

import { createPortal } from "react-dom";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass, Field } from "@/components/ui";
import { sendBackDraftTimesheetAction, type TsState } from "./actions";

function ConfirmSubmit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass("secondary", "sm")}>
      {pending ? "Sending back…" : "Send back"}
    </button>
  );
}

/** Admin control on a Drafts row: asks for a reason, then sends the draft back to the employee. */
export function SendBackButton({ id }: { id: string }) {
  const [state, action] = useActionState<TsState, FormData>(sendBackDraftTimesheetAction, undefined);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className={buttonClass("secondary", "sm")} onClick={() => setOpen(true)}>
        Send back
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={() => setOpen(false)}
          >
            <form action={action} className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <input type="hidden" name="id" value={id} />
              <p className="text-sm text-slate-700">
                Send this timesheet back to the employee? It will leave your Drafts list until they act on it again.
              </p>
              <div className="mt-3">
                <Field label="Reason for the employee" htmlFor="send-back-note" required error={state?.error}>
                  <textarea
                    id="send-back-note"
                    name="note"
                    required
                    rows={2}
                    className="control w-full"
                    placeholder="e.g. Please fill in your hours for this period"
                  />
                </Field>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <ConfirmSubmit />
              </div>
            </form>
          </div>,
          document.body,
        )}
    </>
  );
}
