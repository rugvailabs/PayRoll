"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can, requireUser } from "@/lib/auth";
import { audit, notifyClientUsers, notifyRoles, notifyUsers } from "@/lib/notify";
import { emailLayout, esc, sendEmail } from "@/lib/email";
import { deleteUpload, saveUpload, validateUpload } from "@/lib/files";
import { dateToInput, eachDay, formatDate, formatMinutes, fullName, parseDate, parseHours, periodFor, str } from "@/lib/format";
import { EDITABLE_STATUSES, inPlacement } from "@/lib/timesheets";

export type TsState = { error?: string; ok?: string } | undefined;

async function loadForUser(id: string) {
  const user = await requireUser();
  const ts = await db.timesheet.findFirst({
    where: { id, organizationId: user.organizationId },
    include: { placement: { include: { client: true } }, employee: true, attachments: true },
  });
  if (!ts) return { user, ts: null, isOwner: false, isApprover: false };
  const isOwner = !!user.employee && user.employee.id === ts.employeeId;
  const isApprover = can(user.role, "timesheets.approve");
  return { user, ts, isOwner, isApprover };
}

const editorPath = (id: string, isOwner: boolean, isApprover: boolean) =>
  isOwner && !isApprover ? `/my/timesheets/${id}` : `/timesheets/${id}`;

/** Find or create the draft timesheet for a placement + period, then open the editor. */
export async function startTimesheetAction(fd: FormData) {
  const user = await requireUser();
  const placementId = String(fd.get("placementId") ?? "");
  const startInput = parseDate(fd.get("periodStart"));
  const placement = await db.placement.findFirst({
    where: { id: placementId, organizationId: user.organizationId },
  });
  if (!placement || !startInput) redirect("/my/timesheets?error=invalid");
  const isOwner = user.employee?.id === placement.employeeId;
  const isApprover = can(user.role, "timesheets.approve");
  if (!isOwner && !isApprover) redirect("/dashboard?denied=1");

  const period = periodFor(placement.timesheetFrequency, startInput);
  // Atomic find-or-create: a plain findUnique-then-create here would let two concurrent
  // submissions (double-click, two tabs) both pass the "doesn't exist yet" check and the second
  // create throw on the unique constraint. upsert collapses that into one atomic operation.
  const ts = await db.timesheet.upsert({
    where: { placementId_periodStart_periodEnd: { placementId, periodStart: period.start, periodEnd: period.end } },
    update: {},
    create: {
      organizationId: user.organizationId,
      employeeId: placement.employeeId,
      placementId,
      periodStart: period.start,
      periodEnd: period.end,
    },
  });
  redirect(editorPath(ts.id, isOwner, isApprover));
}

export async function saveTimesheetAction(_: TsState, fd: FormData): Promise<TsState> {
  const id = String(fd.get("id"));
  const intent = String(fd.get("intent") ?? "save"); // save | submit | approve
  const { user, ts, isOwner, isApprover } = await loadForUser(id);
  if (!ts) return { error: "Timesheet not found." };
  if (!isOwner && !isApprover) return { error: "You do not have access to this timesheet." };
  if (!EDITABLE_STATUSES.includes(ts.status)) return { error: "This timesheet can no longer be edited." };
  if (intent === "approve" && !isApprover) return { error: "You cannot approve timesheets." };
  if (intent === "approve" && isOwner) return { error: "You cannot approve your own timesheet — ask another approver to review it." };

  const entries: { workDate: Date; regularMinutes: number; overtimeMinutes: number; leaveMinutes: number; unpaidLeaveMinutes: number }[] = [];
  for (const day of eachDay(ts.periodStart, ts.periodEnd)) {
    const key = dateToInput(day);
    const reg = parseHours(fd.get(`reg_${key}`));
    const ot = parseHours(fd.get(`ot_${key}`));
    const leave = parseHours(fd.get(`leave_${key}`));
    const unpaidLeave = parseHours(fd.get(`unpaidLeave_${key}`));
    if (isNaN(reg) || isNaN(ot) || isNaN(leave) || isNaN(unpaidLeave)) return { error: `Invalid hours on ${formatDate(day)}. Use numbers like 8, 7.5 or 7:30.` };
    if (reg + ot + leave + unpaidLeave > 24 * 60) return { error: `More than 24 hours entered on ${formatDate(day)}.` };
    if ((reg || ot || leave || unpaidLeave) && !inPlacement(ts.placement, day))
      return { error: `${formatDate(day)} is outside the placement dates.` };
    if (reg || ot || leave || unpaidLeave) entries.push({ workDate: day, regularMinutes: reg, overtimeMinutes: ot, leaveMinutes: leave, unpaidLeaveMinutes: unpaidLeave });
  }
  const regularMinutes = entries.reduce((a, e) => a + e.regularMinutes, 0);
  const overtimeMinutes = entries.reduce((a, e) => a + e.overtimeMinutes, 0);
  const leaveMinutes = entries.reduce((a, e) => a + e.leaveMinutes, 0);
  const unpaidLeaveMinutes = entries.reduce((a, e) => a + e.unpaidLeaveMinutes, 0);
  const billableMinutes = regularMinutes + overtimeMinutes;
  const totalMinutes = billableMinutes + leaveMinutes;
  const note = str(fd.get("employeeNote"));

  if (intent !== "save") {
    if (totalMinutes === 0 && unpaidLeaveMinutes === 0) return { error: "Enter hours before submitting." };
    if (billableMinutes > 0 && ts.attachments.length === 0) return { error: "Attach the client-approved timesheet before submitting." };
  }

  const now = new Date();
  const newStatus = intent === "approve" ? "APPROVED" : intent === "submit" ? "SUBMITTED" : ts.status;
  await db.$transaction([
    db.timesheetEntry.deleteMany({ where: { timesheetId: id } }),
    db.timesheetEntry.createMany({ data: entries.map((e) => ({ ...e, timesheetId: id })) }),
    db.timesheet.update({
      where: { id },
      data: {
        regularMinutes,
        overtimeMinutes,
        leaveMinutes,
        unpaidLeaveMinutes,
        totalMinutes,
        billableMinutes,
        employeeNote: note,
        status: newStatus,
        // A real submission always moves the Submitted timestamp forward. Approving must not
        // silently overwrite when the employee originally submitted it — unless there was never a
        // submission to begin with (an admin-authored timesheet approved without ever being
        // submitted), in which case it still needs some timestamp rather than staying blank.
        ...(intent === "submit" ? { submittedAt: now } : intent === "approve" && !ts.submittedAt ? { submittedAt: now } : {}),
        ...(intent !== "save" ? { sentBackAt: null } : {}),
        ...(intent === "approve" ? { reviewedAt: now, reviewedById: user.id, reviewedByName: user.name, reviewNote: null } : {}),
      },
    }),
  ]);

  const who = fullName(ts.employee);
  const period = `${formatDate(ts.periodStart)} – ${formatDate(ts.periodEnd)}`;
  if (intent === "submit") {
    // A resubmission (after the approver rejected it) reads very differently from a first-time
    // submission — call it out so it doesn't look like a brand-new, unreviewed sheet. The Reject
    // button (reviewTimesheetAction) sets status to REJECTED directly; sentBackAt is a separate,
    // unrelated mechanism for nudging an employee to finish a still-unsubmitted DRAFT.
    const isResubmission = ts.status === "REJECTED";
    const verb = isResubmission ? "resubmitted" : "submitted";
    const approverStaff = await db.user.findMany({
      where: { organizationId: user.organizationId, role: { in: ["ADMIN", "MANAGER"] }, isActive: true },
      select: { id: true, name: true, email: true },
    });
    await notifyUsers(user.organizationId, approverStaff.map((a) => a.id), {
      type: "TIMESHEET_SUBMITTED",
      title: `Timesheet ${verb}: ${who}`,
      body: `${ts.placement.client.name} · ${period} · ${formatMinutes(totalMinutes)} hrs`,
      link: `/timesheets/${id}`,
    });
    for (const staff of approverStaff) {
      await sendEmail({
        organizationId: user.organizationId,
        to: staff.email,
        subject: `Timesheet ${verb}: ${who} (${period})`,
        type: "TIMESHEET_SUBMITTED",
        relatedId: id,
        html: emailLayout(
          user.organization.name,
          `Timesheet ${verb}`,
          `<p>Hello ${esc(staff.name)},</p>
           <p><b>${esc(who)}</b> ${verb} a timesheet for <b>${esc(ts.placement.client.name)}</b>, <b>${esc(period)}</b>, totaling <b>${formatMinutes(totalMinutes)} hours</b>.${isResubmission ? " This was previously sent back for changes." : ""}</p>`,
          { label: "Review timesheet", url: `${process.env.APP_URL}/timesheets/${id}` },
        ),
      });
    }
    if (ts.placement.client.portalApproval) {
      const approvers = await notifyClientUsers(user.organizationId, ts.placement.clientId, {
        type: "TIMESHEET_SUBMITTED",
        title: `Timesheet awaiting your approval: ${who}`,
        body: `${period} · ${formatMinutes(totalMinutes)} hrs`,
        link: `/client/timesheets/${id}`,
      });
      for (const a of approvers) {
        await sendEmail({
          organizationId: user.organizationId,
          to: a.email,
          subject: `Timesheet for approval: ${who} (${period})`,
          type: "TIMESHEET_FOR_APPROVAL",
          relatedId: id,
          html: emailLayout(
            user.organization.name,
            "Timesheet awaiting your approval",
            `<p>Hello ${esc(a.name)},</p>
             <p><b>${esc(who)}</b> submitted a timesheet for <b>${esc(period)}</b> totaling <b>${formatMinutes(totalMinutes)} hours</b>.</p>
             <p>Please review and approve it in the client portal.</p>`,
            { label: "Review timesheet", url: `${process.env.APP_URL}/client/timesheets/${id}` },
          ),
        });
      }
    }
  }
  // An approver editing (and possibly approving) someone else's timesheet from this inline editor —
  // as opposed to the plain Approve/Reject buttons on the review page, which already notify — used to
  // leave the employee with no idea their hours or status had changed.
  if (!isOwner && intent !== "save" && ts.employee.userId) {
    const approvedNow = intent === "approve";
    const title = approvedNow ? "Timesheet approved" : "Your timesheet was updated";
    const body = `${ts.placement.client.name} · ${period} · ${formatMinutes(totalMinutes)} hrs${approvedNow ? "" : ` · updated by ${user.name}`}`;
    await notifyUsers(user.organizationId, [ts.employee.userId], {
      type: approvedNow ? "TIMESHEET_APPROVED" : "TIMESHEET_UPDATED",
      title,
      body,
      link: `/my/timesheets/${id}`,
    });
    await sendEmail({
      organizationId: user.organizationId,
      to: ts.employee.email,
      subject: `${title}: ${period}`,
      type: approvedNow ? "TIMESHEET_APPROVED" : "TIMESHEET_UPDATED",
      relatedId: id,
      html: emailLayout(
        user.organization.name,
        title,
        `<p>Hello ${esc(ts.employee.firstName)},</p>
         <p>${esc(user.name)} ${approvedNow ? "approved" : "updated"} your timesheet for <b>${esc(ts.placement.client.name)}</b> (${esc(period)}), now totaling <b>${formatMinutes(totalMinutes)} hours</b>.</p>`,
        { label: "View timesheet", url: `${process.env.APP_URL}/my/timesheets/${id}` },
      ),
    });
  }
  await audit(user.organizationId, user.id, intent.toUpperCase(), "Timesheet", id);
  revalidatePath("/timesheets");
  revalidatePath("/my/timesheets");
  if (intent === "save") return { ok: "Draft saved." };
  redirect(isOwner && !isApprover ? `/my/timesheets?submitted=1` : `/timesheets/${id}?done=${intent}`);
}

export async function uploadAttachmentAction(_: TsState, fd: FormData): Promise<TsState> {
  const id = String(fd.get("id"));
  const { user, ts, isOwner, isApprover } = await loadForUser(id);
  if (!ts) return { error: "Timesheet not found." };
  if (!isOwner && !isApprover) return { error: "You do not have access to this timesheet." };
  if (!EDITABLE_STATUSES.includes(ts.status)) return { error: "This timesheet can no longer be edited." };
  const file = fd.get("file");
  if (!(file instanceof File)) return { error: "Choose a file to upload." };
  const err = await validateUpload(file);
  if (err) return { error: err };
  if (ts.attachments.length >= 10) return { error: "Maximum 10 attachments per timesheet." };
  const storedName = await saveUpload(user.organizationId, file);
  await db.attachment.create({
    data: {
      organizationId: user.organizationId,
      timesheetId: id,
      fileName: file.name.slice(0, 200),
      storedName,
      mimeType: file.type,
      size: file.size,
      uploadedById: user.id,
    },
  });
  revalidatePath(editorPath(id, isOwner, isApprover));
  return { ok: "File attached." };
}

export async function deleteAttachmentAction(fd: FormData) {
  const attId = String(fd.get("attachmentId"));
  const user = await requireUser();
  const att = await db.attachment.findFirst({
    where: { id: attId, organizationId: user.organizationId },
    include: { timesheet: true },
  });
  if (!att) return;
  const isOwner = user.employee?.id === att.timesheet.employeeId;
  const isApprover = can(user.role, "timesheets.approve");
  if ((!isOwner && !isApprover) || !EDITABLE_STATUSES.includes(att.timesheet.status)) return;
  await db.attachment.delete({ where: { id: att.id } });
  await deleteUpload(user.organizationId, att.storedName);
  revalidatePath(editorPath(att.timesheetId, isOwner, isApprover));
}

export async function reviewTimesheetAction(_: TsState, fd: FormData): Promise<TsState> {
  const id = String(fd.get("id"));
  const decision = String(fd.get("decision")); // approve | reject | reopen
  const note = str(fd.get("reviewNote"));
  const { user, ts, isOwner, isApprover } = await loadForUser(id);
  if (!ts) return { error: "Timesheet not found." };

  if (decision === "reopen") {
    // The owning employee may only withdraw their own still-pending submission; an approver can also
    // reopen one they already approved (as long as it hasn't been invoiced).
    if (isOwner && !isApprover) {
      if (ts.status !== "SUBMITTED") return { error: "This timesheet has already been reviewed. Ask your admin to reopen it." };
    } else if (!isApprover) {
      return { error: "You cannot review timesheets." };
    } else if (ts.status !== "APPROVED" && ts.status !== "SUBMITTED") {
      return { error: "Only submitted or approved timesheets can be reopened." };
    }
    if (ts.invoiceId) return { error: "This timesheet is already on an invoice. Remove it there first." };
    await db.timesheet.update({
      where: { id },
      data: { status: "DRAFT", submittedAt: null, reviewedAt: null, reviewedById: null, reviewedByName: null },
    });
    await audit(user.organizationId, user.id, isOwner && !isApprover ? "WITHDRAW" : "REOPEN", "Timesheet", id);
    if (isOwner && !isApprover) {
      await notifyRoles(user.organizationId, ["ADMIN", "MANAGER"], {
        type: "TIMESHEET_WITHDRAWN",
        title: `Timesheet withdrawn: ${fullName(ts.employee)}`,
        body: `${ts.placement.client.name} · ${formatDate(ts.periodStart)} – ${formatDate(ts.periodEnd)}`,
        link: `/timesheets/${id}`,
      });
    }
    revalidatePath("/timesheets");
    revalidatePath("/my/timesheets");
    revalidatePath(editorPath(id, isOwner, isApprover));
    return { ok: isOwner && !isApprover ? "Timesheet withdrawn. You can edit and resubmit it." : "Timesheet moved back to draft." };
  }

  if (!isApprover) return { error: "You cannot review timesheets." };
  if (ts.status !== "SUBMITTED") return { error: "Only submitted timesheets can be approved or rejected." };
  if (decision === "approve" && isOwner) return { error: "You cannot approve your own timesheet — ask another approver to review it." };
  if (decision === "reject" && !note) return { error: "Add a reason so the employee knows what to fix." };
  const approved = decision === "approve";
  await db.timesheet.update({
    where: { id },
    data: { status: approved ? "APPROVED" : "REJECTED", reviewNote: note, reviewedAt: new Date(), reviewedById: user.id, reviewedByName: user.name },
  });
  await audit(user.organizationId, user.id, approved ? "APPROVE" : "REJECT", "Timesheet", id, note ?? undefined);

  // Tell the employee.
  const period = `${formatDate(ts.periodStart)} – ${formatDate(ts.periodEnd)}`;
  const title = approved ? "Timesheet approved" : "Timesheet rejected";
  const empUser = ts.employee.userId;
  if (empUser) {
    await notifyUsers(user.organizationId, [empUser], {
      type: approved ? "TIMESHEET_APPROVED" : "TIMESHEET_REJECTED",
      title,
      body: `${ts.placement.client.name} · ${period}${note ? ` · ${note}` : ""}`,
      link: `/my/timesheets/${id}`,
    });
  }
  await sendEmail({
    organizationId: user.organizationId,
    to: ts.employee.email,
    subject: `${title}: ${period}`,
    type: approved ? "TIMESHEET_APPROVED" : "TIMESHEET_REJECTED",
    relatedId: id,
    html: emailLayout(
      user.organization.name,
      title,
      `<p>Hello ${esc(ts.employee.firstName)},</p>
       <p>Your timesheet for <b>${esc(ts.placement.client.name)}</b> (${esc(period)}, ${formatMinutes(ts.totalMinutes)} hours) was <b>${approved ? "approved" : "rejected"}</b>.</p>
       ${note ? `<p><b>Note:</b> ${esc(note)}</p>` : ""}
       ${approved ? "" : "<p>Please correct it and submit again.</p>"}`,
      { label: "Open timesheet", url: `${process.env.APP_URL}/my/timesheets/${id}` },
    ),
  });
  revalidatePath("/timesheets");
  return { ok: approved ? "Timesheet approved." : "Timesheet rejected and the employee was notified." };
}

/** Approve several submitted timesheets at once from the list page. */
export async function bulkApproveAction(fd: FormData) {
  const user = await requireUser();
  if (!can(user.role, "timesheets.approve")) return;
  const ids = fd.getAll("ids").map(String);
  if (!ids.length) return;
  const sheets = await db.timesheet.findMany({
    // Excludes the actor's own timesheet the same way a non-SUBMITTED one is silently excluded —
    // someone who is both the timesheet's owner and an approver must not be able to approve their
    // own hours via a batch that also includes other people's.
    where: {
      id: { in: ids }, organizationId: user.organizationId, status: "SUBMITTED",
      ...(user.employee ? { employeeId: { not: user.employee.id } } : {}),
    },
    include: { employee: true, placement: { include: { client: true } } },
  });
  const now = new Date();
  await db.timesheet.updateMany({
    where: { id: { in: sheets.map((s) => s.id) } },
    data: { status: "APPROVED", reviewedAt: now, reviewedById: user.id, reviewedByName: user.name },
  });
  // Each row's notification/audit is independent of the others (the one shared write,
  // timesheet.updateMany, already happened above) — no reason to wait on them one at a time.
  await Promise.all(
    sheets.map(async (s) => {
      const period = `${formatDate(s.periodStart)} – ${formatDate(s.periodEnd)}`;
      if (s.employee.userId) {
        await notifyUsers(user.organizationId, [s.employee.userId], {
          type: "TIMESHEET_APPROVED",
          title: "Timesheet approved",
          body: `${s.placement.client.name} · ${period}`,
          link: `/my/timesheets/${s.id}`,
        });
      }
      await sendEmail({
        organizationId: user.organizationId,
        to: s.employee.email,
        subject: `Timesheet approved: ${period}`,
        type: "TIMESHEET_APPROVED",
        relatedId: s.id,
        html: emailLayout(
          user.organization.name,
          "Timesheet approved",
          `<p>Hello ${esc(s.employee.firstName)},</p>
           <p>Your timesheet for <b>${esc(s.placement.client.name)}</b> (${esc(period)}, ${formatMinutes(s.totalMinutes)} hours) was <b>approved</b>.</p>`,
        ),
      });
      await audit(user.organizationId, user.id, "APPROVE", "Timesheet", s.id, "bulk");
    }),
  );
  revalidatePath("/timesheets");
  redirect(`/timesheets?status=SUBMITTED&approved=${sheets.length}`);
}

/** Bulk "Raise": a draft invoice per candidate from the selected approved timesheets. */
export async function raiseAction(fd: FormData) {
  const user = await requireUser();
  if (!can(user.role, "invoices.manage")) redirect("/timesheets?status=APPROVED&raiseError=permission");
  const ids = fd.getAll("ids").map(String);
  if (!ids.length) redirect("/timesheets?status=APPROVED&raiseError=none");
  const { raiseFromTimesheets } = await import("@/lib/raise");
  let result;
  try {
    result = await raiseFromTimesheets(user.organizationId, ids);
  } catch (e) {
    redirect(`/timesheets?status=APPROVED&raiseError=${encodeURIComponent(e instanceof Error ? e.message : "failed")}`);
  }
  await audit(user.organizationId, user.id, "RAISE", "Timesheet", undefined, `${result.invoices} invoice(s)`);
  revalidatePath("/timesheets");
  revalidatePath("/invoices");
  redirect(`/invoices?status=DRAFT&raised=${result.invoices}`);
}

type RevokeResult = { ok: true; invoiceDeleted: boolean; invoiceId: string } | { ok: false; error: string };

/**
 * Pulls one timesheet back off its invoice so the employee can correct and resubmit it — e.g. when a
 * client disputes the hours after the invoice was raised. Blocked once a payment has been recorded.
 * Shared by the single-timesheet action and the bulk "revoke selected invoices" action below.
 */
async function revokeOneTimesheet(oid: string, user: Awaited<ReturnType<typeof requireUser>>, id: string, note: string): Promise<RevokeResult> {
  const ts = await db.timesheet.findFirst({
    where: { id, organizationId: oid },
    include: { employee: true, placement: { include: { client: true } } },
  });
  if (!ts) return { ok: false, error: "Timesheet not found." };
  if (!ts.invoiceId) return { ok: false, error: "This timesheet is not on an invoice." };

  const invoice = await db.invoice.findFirst({ where: { id: ts.invoiceId, organizationId: oid } });
  if (!invoice) return { ok: false, error: "Invoice not found." };
  if (invoice.status === "PAID" || invoice.status === "SETTLED" || invoice.amountPaid > 0 || invoice.deductionsTotal > 0)
    return { ok: false, error: "This invoice already has a payment or deduction recorded. Reverse it before revoking." };

  const invoiceDeleted = await db.$transaction(async (tx) => {
    await tx.invoiceLine.deleteMany({ where: { invoiceId: invoice.id, timesheetId: id } });
    // Re-read the remaining lines from inside the transaction rather than reusing the
    // pre-transaction snapshot — otherwise concurrently revoking two timesheets off the
    // same invoice can each compute the new total from stale data and corrupt it.
    const remainingLines = await tx.invoiceLine.findMany({ where: { invoiceId: invoice.id } });
    if (remainingLines.length === 0) {
      // deleteMany rather than delete: if a concurrently-running revoke on another timesheet from
      // this same invoice already deleted it (cascading away these same "remaining" lines), this
      // is correctly a no-op instead of throwing on a since-vanished row.
      await tx.invoice.deleteMany({ where: { id: invoice.id } });
    } else {
      const newTotal = remainingLines.reduce((a, l) => a + l.amount, 0);
      await tx.invoice.updateMany({ where: { id: invoice.id }, data: { subtotal: newTotal, total: newTotal } });
    }

    await tx.timesheet.update({
      where: { id },
      data: {
        status: "DRAFT", invoiceId: null,
        submittedAt: null, reviewedAt: null, reviewedById: null, reviewedByName: null,
        reviewNote: note,
      },
    });
    return remainingLines.length === 0;
  });

  await audit(oid, user.id, "REVOKE_FROM_INVOICE", "Timesheet", id, note || undefined);

  const period = `${formatDate(ts.periodStart)} – ${formatDate(ts.periodEnd)}`;
  if (ts.employee.userId) {
    await notifyUsers(oid, [ts.employee.userId], {
      type: "TIMESHEET_REVOKED",
      title: "Timesheet pulled back for correction",
      body: `${ts.placement.client.name} · ${period}${note ? ` · ${note}` : ""}`,
      link: `/my/timesheets/${id}`,
    });
  }
  await sendEmail({
    organizationId: oid,
    to: ts.employee.email,
    subject: `Action needed: timesheet pulled back (${period})`,
    type: "TIMESHEET_REVOKED",
    relatedId: id,
    html: emailLayout(
      user.organization.name,
      "Your timesheet needs another look",
      `<p>Hello ${esc(ts.employee.firstName)},</p>
       <p>Your timesheet for <b>${esc(ts.placement.client.name)}</b> (${esc(period)}) was pulled back from invoicing for correction.</p>
       ${note ? `<p><b>Note:</b> ${esc(note)}</p>` : ""}
       <p>Please update it and submit it again.</p>`,
      { label: "Open timesheet", url: `${process.env.APP_URL}/my/timesheets/${id}` },
    ),
  });

  return { ok: true, invoiceDeleted, invoiceId: invoice.id };
}

export async function revokeInvoicedTimesheetAction(_: TsState, fd: FormData): Promise<TsState> {
  const user = await requireUser();
  if (!can(user.role, "invoices.manage") || !can(user.role, "timesheets.approve"))
    return { error: "You do not have permission to do this." };
  const oid = user.organizationId;
  const id = String(fd.get("id"));
  const note = str(fd.get("note")) ?? "";

  const result = await revokeOneTimesheet(oid, user, id, note);
  if (!result.ok) return { error: result.error };

  revalidatePath("/timesheets");
  revalidatePath("/my/timesheets");
  revalidatePath("/invoices");
  if (result.invoiceDeleted) redirect("/invoices?revoked=1");
  revalidatePath(`/invoices/${result.invoiceId}`);
  return { ok: "Timesheet pulled back. The employee can now update and resubmit it." };
}

/**
 * Bulk "Revoke selected" from the Invoices list: pulls every timesheet off each selected invoice,
 * returning them to Draft. Invoices that are VOID, PAID or have a payment recorded are skipped.
 */
export async function bulkRevokeInvoicesAction(fd: FormData) {
  const user = await requireUser();
  if (!can(user.role, "invoices.manage") || !can(user.role, "timesheets.approve")) redirect("/invoices?revokeError=permission");
  const oid = user.organizationId;
  const ids = fd.getAll("ids").map(String);
  if (!ids.length) redirect("/invoices?revokeError=none");

  const invoices = await db.invoice.findMany({
    where: { id: { in: ids }, organizationId: oid },
    include: { timesheets: { select: { id: true } } },
  });

  let skipped = 0;
  const eligible = invoices.filter((inv) => {
    if (inv.status === "VOID" || inv.status === "PAID" || inv.status === "SETTLED" || inv.amountPaid > 0 || inv.deductionsTotal > 0) {
      skipped++;
      return false;
    }
    return true;
  });
  // Different invoices are fully independent, and revokeOneTimesheet now re-reads an invoice's
  // remaining lines from inside its own transaction (rather than a pre-transaction snapshot) and
  // tolerates the invoice already having been deleted — so even multiple timesheets sharing one
  // invoice can safely be revoked concurrently instead of one at a time.
  const results = await Promise.all(
    eligible.flatMap((inv) => inv.timesheets.map((t) => revokeOneTimesheet(oid, user, t.id, "Bulk revoked by admin"))),
  );
  const revoked = results.filter((r) => r.ok).length;

  revalidatePath("/timesheets");
  revalidatePath("/my/timesheets");
  revalidatePath("/invoices");
  redirect(`/invoices?bulkRevoked=${revoked}${skipped ? `&bulkSkipped=${skipped}` : ""}`);
}

/**
 * Shared by the single-timesheet and bulk "send back" actions below. Sends one draft back to its
 * employee — it stays DRAFT, but drops off the admin's Drafts/All list (via sentBackAt) and the
 * employee is nudged to finish it, with the admin's reason shown on their editor the same way a
 * revoke/reject note is. Returns false if the timesheet no longer exists or isn't a draft.
 */
async function sendBackOneDraftTimesheet(oid: string, userId: string, orgName: string, id: string, note: string): Promise<boolean> {
  const ts = await db.timesheet.findFirst({
    where: { id, organizationId: oid },
    include: { employee: true, placement: { include: { client: true } } },
  });
  if (!ts || ts.status !== "DRAFT") return false;

  await db.timesheet.update({ where: { id }, data: { sentBackAt: new Date(), reviewNote: note } });
  await audit(oid, userId, "SEND_BACK", "Timesheet", id, note);

  const period = `${formatDate(ts.periodStart)} – ${formatDate(ts.periodEnd)}`;
  if (ts.employee.userId) {
    await notifyUsers(oid, [ts.employee.userId], {
      type: "TIMESHEET_SENT_BACK",
      title: "Timesheet needs your attention",
      body: `${ts.placement.client.name} · ${period} · ${note}`,
      link: `/my/timesheets/${id}`,
    });
  }
  await sendEmail({
    organizationId: oid,
    to: ts.employee.email,
    subject: `Action needed: timesheet pending (${period})`,
    type: "TIMESHEET_SENT_BACK",
    relatedId: id,
    html: emailLayout(
      orgName,
      "Your timesheet needs attention",
      `<p>Hello ${esc(ts.employee.firstName)},</p>
       <p>Your timesheet for <b>${esc(ts.placement.client.name)}</b> (${esc(period)}) is still in draft and needs your attention.</p>
       <p><b>Note:</b> ${esc(note)}</p>
       <p>Please complete and submit it when you're ready.</p>`,
      { label: "Open timesheet", url: `${process.env.APP_URL}/my/timesheets/${id}` },
    ),
  });
  return true;
}

export async function sendBackDraftTimesheetAction(_: TsState, fd: FormData): Promise<TsState> {
  const user = await requireUser();
  if (!can(user.role, "timesheets.approve")) return { error: "You do not have permission to do this." };
  const id = String(fd.get("id"));
  const note = str(fd.get("note")) ?? "";
  if (!note) return { error: "Enter a reason for the employee." };

  const ok = await sendBackOneDraftTimesheet(user.organizationId, user.id, user.organization.name, id, note);
  if (!ok) return { error: "That timesheet is no longer a draft." };

  revalidatePath("/timesheets");
  revalidatePath("/my/timesheets");
  redirect("/timesheets?status=DRAFT&sentBack=1");
}

/** Bulk "Send back selected" from the Drafts tab: sends every selected draft back with one shared reason. */
export async function bulkSendBackDraftTimesheetsAction(_: TsState, fd: FormData): Promise<TsState> {
  const user = await requireUser();
  if (!can(user.role, "timesheets.approve")) return { error: "You do not have permission to do this." };
  const ids = fd.getAll("ids").map(String);
  const note = str(fd.get("note")) ?? "";
  if (!note) return { error: "Enter a reason for the employees." };
  if (!ids.length) return { error: "Select at least one draft timesheet." };

  let sent = 0;
  for (const id of ids) {
    const ok = await sendBackOneDraftTimesheet(user.organizationId, user.id, user.organization.name, id, note);
    if (ok) sent++;
  }

  revalidatePath("/timesheets");
  revalidatePath("/my/timesheets");
  redirect(`/timesheets?status=DRAFT&sentBack=${sent}`);
}
