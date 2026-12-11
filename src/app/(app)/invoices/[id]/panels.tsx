"use client";

import { createPortal, useFormStatus } from "react-dom";
import { useActionState, useState } from "react";
import { Alert, buttonClass, Card, CardHeader, Field, SelectField, TextField } from "@/components/ui";
import { SubmitButton, useActionToast } from "@/components/ui/client";
import { PAYMENT_METHODS } from "@/lib/options";
import { revokeInvoicedTimesheetAction, type TsState } from "@/app/(app)/timesheets/actions";
import {
  correctPaymentAction, invoiceOpAction, recordPaymentAction, requestPaymentCodeAction,
  resendPaymentReceiptAction, reversePaymentAction, type InvState,
} from "../actions";

export function InvoiceActions({ id, status, onHold, canVoid, dueDate }: { id: string; status: string; onHold: boolean; canVoid: boolean; dueDate: string }) {
  const [state, action] = useActionState<InvState, FormData>(invoiceOpAction, undefined);
  useActionToast(state);
  const btn = (op: string, label: string, variant: "primary" | "secondary" | "danger" = "secondary", confirm?: string) => (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="op" value={op} />
      <SubmitButton variant={variant} size="md" pendingText="Working…" confirm={confirm}>{label}</SubmitButton>
    </form>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/api/invoices/${id}/pdf`} target="_blank" className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Download PDF
        </a>
        {status !== "VOID" && btn("send", status === "DRAFT" ? "Send to client" : "Resend to client", status === "DRAFT" ? "primary" : "secondary", "Email this invoice to the client?")}
        {(status === "SENT" || status === "PARTIAL") && btn("hold", onHold ? "Resume reminders" : "Put on hold")}
        {canVoid && status !== "VOID" && btn("void", "Void", "danger", "Void this invoice?")}
      </div>
      {(status === "SENT" || status === "PARTIAL" || status === "DRAFT") && (
        <form action={action} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="op" value="due" />
          <TextField label="Change due date" name="dueDate" type="date" defaultValue={dueDate} />
          <SubmitButton variant="secondary" size="md">Update</SubmitButton>
        </form>
      )}
    </div>
  );
}

type Row = { amount: string; reason: string; amountError?: string; reasonError?: string };

/** Validates {amount, reason} rows in place, mirroring the server's own rule (parseAdjustments in
 *  actions.ts): a fully blank row is ignored, but a row with either field filled needs both. */
function validateRows(rows: Row[], kind: string): { rows: Row[]; ok: boolean } {
  let ok = true;
  const next = rows.map((row) => {
    const amountEmpty = !row.amount.trim();
    const reasonEmpty = !row.reason.trim();
    if (amountEmpty && reasonEmpty) return { ...row, amountError: undefined, reasonError: undefined };
    const amountError = amountEmpty ? `Enter the ${kind} amount.` : undefined;
    const reasonError = reasonEmpty ? `Enter a reason for the ${kind}.` : undefined;
    if (amountError || reasonError) ok = false;
    return { ...row, amountError, reasonError };
  });
  return { rows: next, ok };
}

/** Add/remove list of {amount, reason} rows, submitted as parallel `${prefix}Amount`/`${prefix}Reason`
 *  fields so the server can pair them back up with FormData.getAll(). */
function AdjustmentRows({ prefix, label, rows, setRows }: { prefix: "deduction" | "additional"; label: string; rows: Row[]; setRows: (f: (r: Row[]) => Row[]) => void }) {
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700">{label}</span>
        <button type="button" onClick={() => setRows((r) => [...r, { amount: "", reason: "" }])} className="text-xs font-medium text-brand-600 hover:underline">
          + Add
        </button>
      </div>
      {rows.map((row, i) => (
        <div key={i}>
          <div className="flex gap-2">
            <div className="w-28 shrink-0">
              <input
                name={`${prefix}Amount`} value={row.amount} placeholder="Amount" inputMode="decimal" aria-invalid={!!row.amountError}
                onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, amount: e.target.value, amountError: undefined } : x)))}
                className="control"
              />
            </div>
            <div className="min-w-0 flex-1">
              <input
                name={`${prefix}Reason`} value={row.reason} placeholder="Reason" aria-invalid={!!row.reasonError}
                onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, reason: e.target.value, reasonError: undefined } : x)))}
                className="control"
              />
            </div>
            <button type="button" onClick={() => setRows((r) => r.filter((_, j) => j !== i))} className="text-xs text-slate-400 hover:text-red-600">
              Remove
            </button>
          </div>
          {(row.amountError || row.reasonError) && (
            <p className="mt-1 text-xs font-medium text-red-600">{row.amountError ?? row.reasonError}</p>
          )}
        </div>
      ))}
    </div>
  );
}

function toCents(s: string) {
  const n = parseFloat(s);
  return isNaN(n) ? 0 : Math.round(n * 100);
}
const fmtCents = (c: number) => `$${(c / 100).toFixed(2)}`;

function ReconciliationHint({ balanceCents, amountStr, deductions, additions }: { balanceCents: number; amountStr: string; deductions: Row[]; additions: Row[] }) {
  const amount = toCents(amountStr);
  const gap = balanceCents - amount;
  const deductionsSum = deductions.reduce((a, r) => a + toCents(r.amount), 0);
  const additionsSum = additions.reduce((a, r) => a + toCents(r.amount), 0);
  if (!amountStr) return null;
  if (gap > 0) {
    return (
      <p className="mt-1.5 text-xs text-slate-500">
        Short by {fmtCents(gap)}. {deductionsSum > 0 ? `${fmtCents(Math.min(deductionsSum, gap))} of ${fmtCents(gap)} explained as a deduction.` : "Optionally explain it as a deduction below, or leave it as a normal partial payment."}
      </p>
    );
  }
  if (gap < 0) {
    const excess = -gap;
    const done = additionsSum >= excess;
    return (
      <p className={`mt-1.5 text-xs ${done ? "text-emerald-600" : "text-amber-600"}`}>
        {fmtCents(additionsSum)} of {fmtCents(excess)} excess explained as additional amount{excess === additionsSum ? "" : " — required before saving"}.
      </p>
    );
  }
  return <p className="mt-1.5 text-xs text-emerald-600">Matches the balance exactly — no deduction or additional amount needed.</p>;
}

export function PaymentForm({ invoiceId, balance, today }: { invoiceId: string; balance: string; today: string }) {
  const [state, action] = useActionState<InvState, FormData>(recordPaymentAction, undefined);
  const fe = state?.fieldErrors ?? {};
  const [amount, setAmount] = useState(balance);
  const [deductions, setDeductions] = useState<Row[]>([]);
  const [additions, setAdditions] = useState<Row[]>([]);
  const balanceCents = toCents(balance);
  return (
    <Card>
      <CardHeader title="Record payment" subtitle="Money received from the client for this invoice." />
      <form action={action} className="space-y-4 p-5">
        <input type="hidden" name="invoiceId" value={invoiceId} />
        {state?.error && <Alert tone="error">{state.error}</Alert>}
        {state?.ok && <Alert tone="success">{state.ok}</Alert>}
        <div>
          <TextField label="Amount received (USD)" name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} error={fe.amount} />
          <ReconciliationHint balanceCents={balanceCents} amountStr={amount} deductions={deductions} additions={additions} />
        </div>
        <TextField label="Payment date" name="paidOn" type="date" required defaultValue={today} error={fe.paidOn} />
        <SelectField label="Method" name="method" options={PAYMENT_METHODS} placeholder={false} defaultValue="ACH" error={fe.method} />
        <TextField label="Reference / check #" name="reference" />
        <AdjustmentRows prefix="deduction" label="Deductions (e.g. BGV fee — settles the balance, not cash received)" rows={deductions} setRows={setDeductions} />
        <AdjustmentRows prefix="additional" label="Additional amounts (e.g. travel allowance — cash received, not invoice revenue)" rows={additions} setRows={setAdditions} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="sendReceipt" className="h-4 w-4 accent-brand-600" />
          Email a payment receipt to the client
        </label>
        <SubmitButton
          variant="success" className="w-full" pendingText="Recording…" confirm="Record this payment?"
          onBeforeArm={() => {
            const d = validateRows(deductions, "deduction");
            const a = validateRows(additions, "additional amount");
            setDeductions(() => d.rows);
            setAdditions(() => a.rows);
            return d.ok && a.ok;
          }}
        >
          Record payment
        </SubmitButton>
      </form>
    </Card>
  );
}

/** Pulls a timesheet back off this invoice when a client disputes it. */
export function RevokeTimesheet({ id }: { id: string }) {
  const [state, action] = useActionState<TsState, FormData>(revokeInvoicedTimesheetAction, undefined);
  useActionToast(state);
  if (state?.ok) return <p className="mt-1 text-xs font-medium text-emerald-600">{state.ok}</p>;
  return (
    <form action={action} className="mt-2 space-y-1.5">
      <input type="hidden" name="id" value={id} />
      <input name="note" placeholder="Reason for the employee (optional)" className="control h-8 text-xs" />
      <SubmitButton variant="danger" size="sm" pendingText="Revoking…" confirm="Pull this timesheet back for correction?">
        Revoke from invoice
      </SubmitButton>
    </form>
  );
}

/** Reverse or correct a payment: mandatory reason + email OTP (two-step verification) before anything happens. */
export function PaymentRowActions({
  paymentId, purpose, amount, remainingCents,
}: { paymentId: string; purpose: "REVERSE_PAYMENT" | "CORRECT_PAYMENT"; amount: string; remainingCents?: number }) {
  const [codeState, codeAction] = useActionState<InvState, FormData>(requestPaymentCodeAction, undefined);
  const [finalState, finalAction] = useActionState<InvState, FormData>(purpose === "REVERSE_PAYMENT" ? reversePaymentAction : correctPaymentAction, undefined);
  const [open, setOpen] = useState(false);
  const [correctedAmount, setCorrectedAmount] = useState(amount);
  const [deductions, setDeductions] = useState<Row[]>([]);
  const [additions, setAdditions] = useState<Row[]>([]);
  const codeSent = !!codeState?.ok;
  const label = purpose === "REVERSE_PAYMENT" ? "Reverse" : "Correct";

  return (
    <>
      <button type="button" className="text-xs font-medium text-slate-500 hover:text-brand-600" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
              <h3 className="text-base font-semibold text-slate-900">{label} payment</h3>
              <p className="mt-1 text-xs text-slate-500">Requires a reason and a one-time code emailed to your account. This never edits the original record in place.</p>

              {/* Two independent, sibling forms — the code request can't be nested inside the
                  confirm form (HTML forbids nested <form>s), so it's a separate submission. */}
              <form action={codeAction} className="mt-4 flex items-center gap-2">
                <input type="hidden" name="paymentId" value={paymentId} />
                <input type="hidden" name="purpose" value={purpose} />
                <SubmitButton variant="secondary" size="sm" pendingText="Sending…">
                  {codeSent ? "Resend code" : "Send code"}
                </SubmitButton>
                {codeState?.error && <span className="text-xs text-red-600">{codeState.error}</span>}
                {codeState?.ok && <span className="text-xs text-emerald-600">{codeState.ok}</span>}
              </form>

              <form action={finalAction} className="mt-3 space-y-3">
                <input type="hidden" name="paymentId" value={paymentId} />
                <Field label={`Reason for the ${label.toLowerCase()}`} htmlFor="reason" required>
                  <textarea id="reason" name="reason" required rows={2} className="control w-full" />
                </Field>

                {purpose === "CORRECT_PAYMENT" && (
                  <div className="space-y-3 rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-600">Corrected payment (original ${amount} will be reversed)</p>
                    <div>
                      <TextField
                        label="Corrected amount received" name="amount" inputMode="decimal" required
                        value={correctedAmount} onChange={(e) => setCorrectedAmount(e.target.value)}
                      />
                      {remainingCents !== undefined && (
                        <ReconciliationHint balanceCents={remainingCents} amountStr={correctedAmount} deductions={deductions} additions={additions} />
                      )}
                    </div>
                    <TextField label="Payment date" name="paidOn" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
                    <SelectField label="Method" name="method" options={PAYMENT_METHODS} placeholder={false} defaultValue="ACH" />
                    <TextField label="Reference / check #" name="reference" />
                    <AdjustmentRows prefix="deduction" label="Deductions (e.g. BGV fee — settles the balance, not cash received)" rows={deductions} setRows={setDeductions} />
                    <AdjustmentRows prefix="additional" label="Additional amounts (e.g. travel allowance — cash received, not invoice revenue)" rows={additions} setRows={setAdditions} />
                  </div>
                )}

                <Field label="Verification code" htmlFor="code" required hint="Sent to your account email, expires in 10 minutes.">
                  <input id="code" name="code" required inputMode="numeric" maxLength={6} className="control w-32 tracking-widest" disabled={!codeSent} />
                </Field>

                {finalState?.error && <Alert tone="error">{finalState.error}</Alert>}
                {finalState?.ok && <Alert tone="success">{finalState.ok}</Alert>}

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cancel</button>
                  <SubmitButton variant="danger" pendingText="Working…" disabled={!codeSent}>Confirm {label.toLowerCase()}</SubmitButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Emails the "payment received" receipt for this payment — can be clicked any number of times. */
export function ResendReceiptButton({ paymentId }: { paymentId: string }) {
  const [state, action] = useActionState<InvState, FormData>(resendPaymentReceiptAction, undefined);
  useActionToast(state);
  return (
    <form action={action}>
      <input type="hidden" name="paymentId" value={paymentId} />
      <SendButton />
    </form>
  );
}

function SendButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="text-xs font-medium text-slate-500 hover:text-brand-600 disabled:opacity-60">
      {pending ? "Sending…" : "Resend receipt"}
    </button>
  );
}
