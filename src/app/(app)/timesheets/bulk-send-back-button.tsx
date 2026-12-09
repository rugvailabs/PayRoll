"use client";

import { createPortal } from "react-dom";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass, Field } from "@/components/ui";
import { bulkSendBackDraftTimesheetsAction, type TsState } from "./actions";

function ConfirmSubmit({ count }: { count: number }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass("secondary", "sm")}>
      {pending ? "Sending back…" : `Send back ${count}`}
    </button>
  );
}

/** Sends every currently checked Drafts row back to its employee at once, with one shared reason. */
export function BulkSendBackButton() {
  const [state, action] = useActionState<TsState, FormData>(bulkSendBackDraftTimesheetsAction, undefined);
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [empty, setEmpty] = useState(false);

  const handleOpen = () => {
    const checked = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="ids"]:checked')).map((el) => el.value);
    if (checked.length === 0) {
      setEmpty(true);
      return;
    }
    setEmpty(false);
    setIds(checked);
    setOpen(true);
  };

  return (
    <>
      <button type="button" className={buttonClass("secondary", "sm")} onClick={handleOpen}>
        Send back selected
      </button>
      {empty && <p className="basis-full text-xs text-red-600">Select at least one draft first.</p>}
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={() => setOpen(false)}
          >
            <form action={action} className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
              {ids.map((id) => (
                <input key={id} type="hidden" name="ids" value={id} />
              ))}
              <p className="text-sm text-slate-700">
                Send the selected <b>{ids.length}</b> draft timesheet(s) back to their employees? They&apos;ll leave your Drafts list until acted on again.
              </p>
              <div className="mt-3">
                <Field label="Reason for the employees" htmlFor="bulk-send-back-note" required error={state?.error}>
                  <textarea
                    id="bulk-send-back-note"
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
                <ConfirmSubmit count={ids.length} />
              </div>
            </form>
          </div>,
          document.body,
        )}
    </>
  );
}
