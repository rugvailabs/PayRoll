"use client";

import { useActionState, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Download, Paperclip, Trash2, Upload } from "lucide-react";
import { Alert, Card, CardHeader, cn, Legend, StatPill } from "@/components/ui";
import { SubmitButton } from "@/components/ui/client";
import { deleteAttachmentAction, saveTimesheetAction, uploadAttachmentAction, type TsState } from "./actions";

type Day = { key: string; label: string; dow: string; weekend: boolean; inRange: boolean; reg: string; ot: string; leave: string; unpaidLeave: string };
type Att = { id: string; fileName: string; size: number; createdAt: string };

type DayType = "WORKED" | "PAID_LEAVE" | "UNPAID_LEAVE";
const DAY_TYPE_LABEL: Record<DayType, string> = { WORKED: "Worked", PAID_LEAVE: "Paid leave", UNPAID_LEAVE: "Unpaid leave" };
// `auto` marks hours the UI filled in as a convenience default (e.g. "8" when first switching into
// a leave type), as opposed to a value the person actually typed or saved. Only an auto value gets
// cleared on the next type switch — otherwise switching Worked -> Paid leave -> Worked back again
// would silently leave the auto-filled 8h sitting there counted as real worked hours.
type DayValue = { type: DayType; hours: string; ot: string; auto?: boolean };

// Leave is taken in half/full days, not arbitrary hour counts — a standard day is 8 hours.
const FULL_DAY_HOURS = "8";
const HALF_DAY_HOURS = "4";
const isHalfDay = (hours: string) => toMinutes(hours) <= toMinutes(HALF_DAY_HOURS);

/** A day's saved reg/ot/leave/unpaidLeave fields collapse to a single type + hours for the UI.
 *  If a legacy day somehow has more than one bucket filled, leave wins over worked, since that's
 *  the stronger signal ("this day is leave") — the other bucket is dropped on next save. */
function dayValue(d: Day): DayValue {
  if (toMinutes(d.leave) > 0) return { type: "PAID_LEAVE", hours: d.leave, ot: "" };
  if (toMinutes(d.unpaidLeave) > 0) return { type: "UNPAID_LEAVE", hours: d.unpaidLeave, ot: "" };
  return { type: "WORKED", hours: d.reg, ot: d.ot };
}

function toMinutes(s: string) {
  const v = s.trim();
  if (!v) return 0;
  if (/^\d{1,2}:\d{2}$/.test(v)) {
    const [h, m] = v.split(":").map(Number);
    return h * 60 + m;
  }
  const n = parseFloat(v);
  return isNaN(n) ? 0 : Math.round(n * 60);
}
const fmt = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

export function TimesheetEditor({
  id,
  days,
  editable,
  canApprove,
  note,
  attachments,
}: {
  id: string;
  days: Day[];
  editable: boolean;
  canApprove: boolean;
  note: string;
  attachments: Att[];
}) {
  const [state, action] = useActionState<TsState, FormData>(saveTimesheetAction, undefined);
  const [upState, upAction] = useActionState<TsState, FormData>(uploadAttachmentAction, undefined);
  const [values, setValues] = useState<Record<string, DayValue>>(() => Object.fromEntries(days.map((d) => [d.key, dayValue(d)])));
  const [clickedIntent, setClickedIntent] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // A clicked submit button's name/value pair isn't reliably included in the FormData React
  // builds for the very first submission of a given action (reproducibly missing on click 1,
  // present from click 2 onward). Driving the value from a controlled hidden field we flush
  // synchronously before manually requesting submission sidesteps that entirely.
  const submitWithIntent = (e: React.MouseEvent<HTMLButtonElement>, intent: string) => {
    e.preventDefault();
    flushSync(() => setClickedIntent(intent));
    formRef.current?.requestSubmit();
  };

  const totals = useMemo(() => {
    let reg = 0, ot = 0, leave = 0, unpaidLeave = 0;
    for (const v of Object.values(values)) {
      const h = toMinutes(v.hours);
      if (v.type === "WORKED") { reg += h; ot += toMinutes(v.ot); }
      else if (v.type === "PAID_LEAVE") leave += h;
      else unpaidLeave += h;
    }
    // Unpaid leave is tracked but deliberately excluded from Total — nothing pays for it.
    return { reg, ot, leave, unpaidLeave, total: reg + ot + leave };
  }, [values]);

  const fillWeekdays = () =>
    setValues((prev) => {
      const next = { ...prev };
      for (const d of days)
        if (!d.weekend && d.inRange && next[d.key].type === "WORKED" && !next[d.key].hours) next[d.key] = { ...next[d.key], hours: "8" };
      return next;
    });

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <form ref={formRef} action={action} className="xl:col-span-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="intent" value={clickedIntent ?? "save"} readOnly />
        <div className="mb-5 flex flex-wrap gap-3">
          <StatPill label="Total" value={fmt(totals.total)} tone="purple" />
          <StatPill label="Billable" value={fmt(totals.reg + totals.ot)} tone="green" />
          <StatPill label="Regular" value={fmt(totals.reg)} tone="amber" />
          <StatPill label="Overtime" value={fmt(totals.ot)} tone="blue" />
          <StatPill label="Paid leave" value={fmt(totals.leave)} tone="slate" />
          <StatPill label="Unpaid leave" value={fmt(totals.unpaidLeave)} tone="red" />
        </div>
        <div className="mb-3">
          <Legend
            items={[
              { label: "Weekend", tone: "slate" },
              { label: "Draft", tone: "slate" },
              { label: "Submitted", tone: "blue" },
              { label: "Approved", tone: "green" },
              { label: "Rejected", tone: "red" },
            ]}
          />
        </div>
        <Card>
          <CardHeader
            title="Daily hours"
            subtitle={editable ? "Pick a type for each day, then enter its hours as 8, 7.5 or 7:30." : "Read only"}
            actions={editable && (
              <button type="button" onClick={fillWeekdays} className="text-sm font-medium text-brand-600 hover:underline">
                Fill weekdays with 8h
              </button>
            )}
          />
          <div className="table-wrap max-h-[560px] overflow-y-auto">
            <table className="data-table">
              <thead className="sticky top-0 z-10">
                <tr><th>Date</th><th>Day</th><th className="w-40">Type</th><th className="w-32">Hours</th><th className="w-28">Overtime</th><th className="text-right">Total</th></tr>
              </thead>
              <tbody>
                {days.map((d) => {
                  const v = values[d.key];
                  const hrs = toMinutes(v.hours);
                  const otMin = v.type === "WORKED" ? toMinutes(v.ot) : 0;
                  const disabled = !editable || !d.inRange;
                  const setDay = (patch: Partial<DayValue>) => setValues((p) => ({ ...p, [d.key]: { ...p[d.key], ...patch } }));
                  // Leave is granted against scheduled work days — a weekend was never going to be
                  // worked anyway, so "taking leave" on one isn't a meaningful concept. Restrict the
                  // option list to Worked (any pre-existing non-Worked value still shows, so old data
                  // isn't hidden, it just can't be newly chosen) rather than merely greying it out,
                  // which would still let someone pick a type that doesn't correspond to real policy.
                  const typeOptions: DayType[] = d.weekend
                    ? (["WORKED", ...(v.type !== "WORKED" ? [v.type] : [])] as DayType[])
                    : (Object.keys(DAY_TYPE_LABEL) as DayType[]);
                  return (
                    <tr key={d.key} className={cn(d.weekend && "bg-slate-100", !d.inRange && "opacity-40")}>
                      <td className="font-medium">{d.label}</td>
                      <td className={cn(d.weekend ? "text-slate-400" : "text-slate-600")}>{d.dow}</td>
                      <td className="py-1.5">
                        <select
                          value={v.type}
                          disabled={disabled || (d.weekend && typeOptions.length < 2)}
                          onChange={(e) => {
                            const type = e.target.value as DayType;
                            if (type !== "WORKED") {
                              // Switching into a leave type for the first time needs a starting
                              // duration — default to a full day rather than leaving Hours at 0.
                              // Replace an existing auto-filled value too, not just a blank one.
                              const needsDefault = v.auto || toMinutes(v.hours) === 0;
                              setDay({ type, ...(needsDefault ? { hours: FULL_DAY_HOURS, auto: true } : { auto: false }) });
                            } else {
                              // Switching back to Worked: an auto-filled leave default was never
                              // really hours worked — clear it instead of silently counting it as
                              // regular time. A value the person actually typed is left alone.
                              setDay({ type, ...(v.auto ? { hours: "", auto: false } : {}) });
                            }
                          }}
                          className="control w-full text-sm"
                        >
                          {typeOptions.map((t) => (
                            <option key={t} value={t}>{DAY_TYPE_LABEL[t]}</option>
                          ))}
                        </select>
                        {/* The server action still reads reg_/ot_/leave_/unpaidLeave_ per day — map the
                            single Type+Hours selection back onto those four fields behind the scenes. */}
                        <input type="hidden" name={`reg_${d.key}`} value={v.type === "WORKED" ? v.hours : "0"} />
                        <input type="hidden" name={`leave_${d.key}`} value={v.type === "PAID_LEAVE" ? v.hours : "0"} />
                        <input type="hidden" name={`unpaidLeave_${d.key}`} value={v.type === "UNPAID_LEAVE" ? v.hours : "0"} />
                      </td>
                      <td className="py-1.5">
                        {v.type === "WORKED" ? (
                          <input
                            value={v.hours}
                            disabled={disabled}
                            inputMode="decimal"
                            onChange={(e) => setDay({ hours: e.target.value, auto: false })}
                            className="control w-24 text-right tabular-nums"
                            placeholder="0"
                          />
                        ) : (
                          <select
                            value={isHalfDay(v.hours) ? "HALF" : "FULL"}
                            disabled={disabled}
                            onChange={(e) => setDay({ hours: e.target.value === "HALF" ? HALF_DAY_HOURS : FULL_DAY_HOURS, auto: false })}
                            className="control w-32 text-sm"
                          >
                            <option value="FULL">Full day</option>
                            <option value="HALF">Half day</option>
                          </select>
                        )}
                      </td>
                      <td className="py-1.5">
                        <input
                          name={`ot_${d.key}`}
                          value={v.type === "WORKED" ? v.ot : ""}
                          disabled={disabled || v.type !== "WORKED"}
                          inputMode="decimal"
                          onChange={(e) => setDay({ ot: e.target.value })}
                          className="control w-24 text-right tabular-nums"
                          placeholder={v.type === "WORKED" ? "0" : "—"}
                        />
                      </td>
                      <td className="text-right tabular-nums">
                        {v.type === "UNPAID_LEAVE" ? (
                          hrs > 0 ? <span className="text-slate-400">{fmt(hrs)} (unpaid)</span> : "—"
                        ) : hrs + otMin > 0 ? (
                          <span className="text-slate-500">{fmt(hrs + otMin)}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 font-semibold text-slate-900">
                  <td className="px-4 py-3" colSpan={4}>
                    Total
                    <span className="block text-xs font-normal text-slate-500">
                      Regular {fmt(totals.reg)} · Paid leave {fmt(totals.leave)} · Unpaid leave {fmt(totals.unpaidLeave)}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{fmt(totals.ot)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{fmt(totals.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="border-t border-slate-100 p-5">
            <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="employeeNote">Comments</label>
            <textarea id="employeeNote" name="employeeNote" defaultValue={note} disabled={!editable} className="control min-h-16" />
          </div>
          {editable && (
            <div className="rounded-b-xl border-t border-slate-100 bg-slate-50 px-5 py-4">
              <div className="flex flex-wrap justify-end gap-2">
                <SubmitButton active={clickedIntent === "save"} onClick={(e) => submitWithIntent(e, "save")} variant="warning">Save draft</SubmitButton>
                {canApprove ? (
                  <SubmitButton active={clickedIntent === "approve"} onClick={(e) => submitWithIntent(e, "approve")} variant="success" pendingText="Approving…" confirm="Save and approve this timesheet?">Save &amp; approve</SubmitButton>
                ) : (
                  <SubmitButton active={clickedIntent === "submit"} onClick={(e) => submitWithIntent(e, "submit")} variant="success" pendingText="Submitting…" confirm="Submit this timesheet for approval? You won't be able to edit it until it's reviewed.">Submit for approval</SubmitButton>
                )}
              </div>
              {state?.error && <div className="mt-3"><Alert tone="error">{state.error}</Alert></div>}
              {state?.ok && <div className="mt-3"><Alert tone="success">{state.ok}</Alert></div>}
            </div>
          )}
        </Card>
      </form>

      <Card className="h-fit">
        <CardHeader title="Client-approved timesheet" subtitle="Required before submitting" />
        <div className="space-y-3 p-5">
          {attachments.length === 0 && <p className="text-sm text-slate-500">No files attached yet.</p>}
          <ul className="space-y-2">
            {attachments.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <Paperclip size={15} className="shrink-0 text-slate-400" />
                <a href={`/api/attachments/${a.id}`} target="_blank" className="flex-1 truncate text-brand-600 hover:underline">
                  {a.fileName}
                </a>
                <span className="text-xs text-slate-400">{(a.size / 1024).toFixed(0)} KB</span>
                <a href={`/api/attachments/${a.id}?download=1`} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Download file">
                  <Download size={14} />
                </a>
                {editable && (
                  <form action={deleteAttachmentAction}>
                    <input type="hidden" name="attachmentId" value={a.id} />
                    <SubmitButton
                      variant="ghost"
                      size="sm"
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label="Remove file"
                      confirm={`Remove "${a.fileName}"?`}
                    >
                      <Trash2 size={14} />
                    </SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {editable && (
            <form action={upAction} className="space-y-2">
              <input type="hidden" name="id" value={id} />
              <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 hover:border-brand-300 hover:bg-brand-50/40">
                <Upload size={20} className="text-slate-400" />
                <span>Choose a PDF or image file</span>
                <span className="text-xs">Max 3 MB</span>
                <input type="file" name="file" className="mt-2 text-xs" accept=".pdf,.png,.jpg,.jpeg" required />
              </label>
              <SubmitButton variant="secondary" className="w-full" pendingText="Uploading…">Upload file</SubmitButton>
              {upState?.error && <Alert tone="error">{upState.error}</Alert>}
              {upState?.ok && <Alert tone="success">{upState.ok}</Alert>}
            </form>
          )}
        </div>
      </Card>
    </div>
  );
}
