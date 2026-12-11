"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/notify";
import { addDays, formatDate, formatMoney, parseDate, parseMoney, parseSignedMoney, str } from "@/lib/format";
import { emailInvoice, linesFromTimesheets } from "@/lib/invoicing";
import { recordPayment, sendPaymentReceipt } from "@/lib/payments";
import { balanceOf } from "@/lib/finance";
import { issueVerificationCode, verifyCode } from "@/lib/otp";

export type InvState = { error?: string; ok?: string; fieldErrors?: Record<string, string> } | undefined;

export async function createInvoiceAction(_: InvState, fd: FormData): Promise<InvState> {
  const user = await requirePermission("invoices.manage");
  const oid = user.organizationId;
  const clientId = String(fd.get("clientId") ?? "");
  const client = await db.client.findFirst({ where: { id: clientId, organizationId: oid } });
  if (!client) return { error: "Choose a client." };

  const ids = fd.getAll("timesheetIds").map(String);
  const timesheets = ids.length
    ? await db.timesheet.findMany({
        where: { id: { in: ids }, organizationId: oid, status: "APPROVED", invoiceId: null, placement: { clientId } },
        include: { employee: true, placement: true },
        orderBy: [{ employee: { firstName: "asc" } }, { periodStart: "asc" }],
      })
    : [];
  if (timesheets.length !== ids.length) return { error: "Some timesheets are no longer available. Reload the page." };

  const lines: { description: string; minutes: number; rate: number; amount: number; timesheetId?: string }[] =
    linesFromTimesheets(timesheets);

  // Optional manual line (e.g. expenses, adjustments, fixed fees).
  const extraDesc = str(fd.get("extraDescription"));
  const extraAmount = parseSignedMoney(fd.get("extraAmount"));
  if (extraDesc || fd.get("extraAmount")) {
    if (!extraDesc) return { fieldErrors: { extraDescription: "Description required" } };
    if (isNaN(extraAmount) || extraAmount === 0) return { fieldErrors: { extraAmount: "Enter an amount" } };
    lines.push({ description: extraDesc, minutes: 0, rate: 0, amount: extraAmount });
  }
  if (lines.length === 0) return { error: "Select at least one approved timesheet or add a line item." };

  const issueDate = parseDate(fd.get("issueDate"));
  if (!issueDate) return { fieldErrors: { issueDate: "Issue date is required" } };
  const dueDate = parseDate(fd.get("dueDate")) ?? addDays(issueDate, client.paymentTermsDays);
  if (dueDate < issueDate) return { fieldErrors: { dueDate: "Due date must be on or after the issue date" } };
  const total = lines.reduce((a, l) => a + l.amount, 0);
  if (total <= 0) return { error: "Invoice total must be greater than zero." };

  const periodStart = timesheets.length ? new Date(Math.min(...timesheets.map((t) => t.periodStart.getTime()))) : null;
  const periodEnd = timesheets.length ? new Date(Math.max(...timesheets.map((t) => t.periodEnd.getTime()))) : null;

  const invoice = await db.$transaction(async (tx) => {
    const org = await tx.organization.update({ where: { id: oid }, data: { nextInvoiceNo: { increment: 1 } } });
    const invoiceNumber = `${org.invoicePrefix}${org.nextInvoiceNo - 1}`;
    const inv = await tx.invoice.create({
      data: {
        organizationId: oid,
        clientId,
        invoiceNumber,
        issueDate,
        dueDate,
        periodStart,
        periodEnd,
        subtotal: total,
        total,
        notes: str(fd.get("notes")),
        lines: { create: lines },
      },
    });
    // Guard against double invoicing under concurrency.
    const claimed = await tx.timesheet.updateMany({
      where: { id: { in: timesheets.map((t) => t.id) }, invoiceId: null },
      data: { invoiceId: inv.id },
    });
    if (claimed.count !== timesheets.length) throw new Error("Timesheets were invoiced by someone else.");
    return inv;
  }).catch((e: Error) => e);
  if (invoice instanceof Error) return { error: invoice.message };

  await audit(oid, user.id, "CREATE", "Invoice", invoice.id, invoice.invoiceNumber);
  if (fd.get("sendNow") === "on") {
    await emailInvoice(oid, invoice.id);
    await audit(oid, user.id, "SEND", "Invoice", invoice.id);
  }
  revalidatePath("/invoices");
  redirect(`/invoices/${invoice.id}?created=1`);
}

export async function invoiceOpAction(_: InvState, fd: FormData): Promise<InvState> {
  const user = await requirePermission("invoices.manage");
  const oid = user.organizationId;
  const id = String(fd.get("id"));
  const op = String(fd.get("op"));
  const inv = await db.invoice.findFirst({ where: { id, organizationId: oid } });
  if (!inv) return { error: "Invoice not found." };

  switch (op) {
    case "send": {
      if (inv.status === "VOID") return { error: "Void invoices cannot be sent." };
      const r = await emailInvoice(oid, id, inv.status === "DRAFT" ? "INVOICE_SENT" : "INVOICE_RESENT");
      await audit(oid, user.id, "SEND", "Invoice", id);
      revalidatePath(`/invoices/${id}`);
      return r.status === "FAILED"
        ? { error: `Email failed: ${r.error}` }
        : { ok: r.status === "LOGGED" ? "Invoice marked as sent. SMTP is not configured, so the email was saved to the Email Outbox." : "Invoice emailed to the client." };
    }
    case "hold":
      await db.invoice.update({ where: { id }, data: { onHold: !inv.onHold } });
      await audit(oid, user.id, inv.onHold ? "RELEASE_HOLD" : "HOLD", "Invoice", id);
      revalidatePath(`/invoices/${id}`);
      return { ok: inv.onHold ? "Reminders resumed." : "Invoice on hold. Automatic reminders are paused." };
    case "void":
      if (inv.amountPaid > 0 || inv.deductionsTotal > 0) return { error: "This invoice has payments or deductions. Reverse them before voiding." };
      await db.$transaction([
        db.timesheet.updateMany({ where: { invoiceId: id }, data: { invoiceId: null } }),
        db.invoice.update({ where: { id }, data: { status: "VOID" } }),
      ]);
      await audit(oid, user.id, "VOID", "Invoice", id);
      revalidatePath(`/invoices/${id}`);
      return { ok: "Invoice voided. Its timesheets can be invoiced again." };
    case "due": {
      const due = parseDate(fd.get("dueDate"));
      if (!due || due < inv.issueDate) return { error: "Enter a due date on or after the issue date." };
      await db.invoice.update({ where: { id }, data: { dueDate: due, remindersSent: "" } });
      await audit(oid, user.id, "CHANGE_DUE", "Invoice", id, formatDate(due));
      revalidatePath(`/invoices/${id}`);
      return { ok: "Due date updated." };
    }
  }
  return { error: "Unknown action." };
}

type Adjustment = { type: "DEDUCTION" | "ADDITIONAL"; amount: number; reason: string };

/** Parses the parallel deductionAmount[]/deductionReason[] and additionalAmount[]/additionalReason[]
 *  fields produced by the dynamic row UI into a validated adjustment list, skipping blank rows. */
function parseAdjustments(fd: FormData, prefix: "deduction" | "additional", type: Adjustment["type"]): Adjustment[] | { error: string } {
  const amounts = fd.getAll(`${prefix}Amount`).map(String);
  const reasons = fd.getAll(`${prefix}Reason`).map(String);
  const rows: Adjustment[] = [];
  for (let i = 0; i < Math.max(amounts.length, reasons.length); i++) {
    const amountStr = amounts[i] ?? "";
    const reason = (reasons[i] ?? "").trim();
    if (!amountStr.trim() && !reason) continue; // fully blank row, ignore
    const amount = parseMoney(amountStr);
    if (isNaN(amount) || amount <= 0) return { error: `Enter a valid ${prefix} amount.` };
    if (!reason) return { error: `Enter a reason for the ${prefix} amount.` };
    rows.push({ type, amount, reason });
  }
  return rows;
}

export async function recordPaymentAction(_: InvState, fd: FormData): Promise<InvState> {
  const user = await requirePermission("payments.manage");
  const oid = user.organizationId;
  const id = String(fd.get("invoiceId"));
  const inv = await db.invoice.findFirst({ where: { id, organizationId: oid } });
  if (!inv) return { error: "Invoice not found." };
  if (inv.status === "DRAFT") return { error: "Send the invoice before recording a payment." };
  if (inv.status === "VOID" || inv.status === "PAID" || inv.status === "SETTLED") return { error: "This invoice is not open." };

  const amount = parseMoney(fd.get("amount"));
  const paidOn = parseDate(fd.get("paidOn"));
  const fe: Record<string, string> = {};
  if (isNaN(amount) || amount <= 0) fe.amount = "Enter the amount received";
  if (!paidOn) fe.paidOn = "Payment date is required";
  const method = str(fd.get("method")) ?? "ACH";
  if (!["ACH", "WIRE", "CHECK", "CARD", "OTHER"].includes(method)) fe.method = "Invalid method";
  if (Object.keys(fe).length) return { fieldErrors: fe };

  const deductions = parseAdjustments(fd, "deduction", "DEDUCTION");
  if ("error" in deductions) return { error: deductions.error };
  const additions = parseAdjustments(fd, "additional", "ADDITIONAL");
  if ("error" in additions) return { error: additions.error };
  const deductionsSum = deductions.reduce((a, d) => a + d.amount, 0);
  const additionsSum = additions.reduce((a, d) => a + d.amount, 0);

  const remaining = balanceOf(inv);
  const gap = remaining - amount; // positive = short, negative = overpaid
  if (gap > 0) {
    if (additionsSum > 0) return { error: "There's no excess to explain — this payment is short, not over. Remove the additional amount(s) or use a deduction instead." };
    if (deductionsSum > gap) return { error: `Deductions (${formatMoney(deductionsSum)}) cannot exceed the shortfall of ${formatMoney(gap)}.` };
  } else if (gap < 0) {
    const excess = -gap;
    if (deductionsSum > 0) return { error: "There's no shortfall to deduct — this payment exceeds the balance. Remove the deduction(s) or use an additional amount instead." };
    if (additionsSum !== excess) return { error: `The amount received is ${formatMoney(excess)} above the balance — categorize all of it as additional amount(s) (currently ${formatMoney(additionsSum)} explained).` };
  } else {
    if (deductionsSum > 0 || additionsSum > 0) return { error: "This payment exactly matches the balance — no deduction or additional amount is needed." };
  }

  const result = await recordPayment(oid, id, {
    amount, paidOn: paidOn!, method, reference: str(fd.get("reference")), notes: str(fd.get("notes")),
    recordedById: user.id, sendReceipt: fd.get("sendReceipt") === "on",
    adjustments: [...deductions, ...additions],
  });
  revalidatePath(`/invoices/${id}`);
  revalidatePath("/accounting");
  if (result?.duplicate) return { ok: "This looks like the same payment submitted twice — it was already recorded, so it wasn't entered again." };
  if (result && "receiptFailed" in result && result.receiptFailed) {
    return { ok: `Payment of ${formatMoney(amount)} recorded, but the receipt email to the client failed to send. Check the Email Outbox.` };
  }
  return { ok: `Payment of ${formatMoney(amount)} recorded.` };
}

/** (Re)sends the payment receipt email — no limit on how many times, e.g. if the client says they never got it. */
export async function resendPaymentReceiptAction(_: InvState, fd: FormData): Promise<InvState> {
  const user = await requirePermission("payments.manage");
  const paymentId = String(fd.get("paymentId"));
  const result = await sendPaymentReceipt(user.organizationId, paymentId);
  if (result.error) return { error: result.error };
  return { ok: "Receipt emailed to the client." };
}

/** Sends an email OTP to the acting admin before they can reverse or correct a payment. */
export async function requestPaymentCodeAction(_: InvState, fd: FormData): Promise<InvState> {
  const user = await requirePermission("payments.manage");
  const purpose = String(fd.get("purpose"));
  if (purpose !== "REVERSE_PAYMENT" && purpose !== "CORRECT_PAYMENT") return { error: "Unknown action." };
  const paymentId = String(fd.get("paymentId"));
  const p = await db.payment.findFirst({ where: { id: paymentId, organizationId: user.organizationId }, include: { invoice: { include: { client: true } } } });
  if (!p) return { error: "Payment not found." };
  if (p.reversedAt) return { error: "This payment was already reversed." };
  const action = purpose === "REVERSE_PAYMENT" ? "reversing" : "correcting";
  const context = `${action} a ${formatMoney(p.amount)} payment on invoice ${p.invoice.invoiceNumber} for ${p.invoice.client.name}`;
  await issueVerificationCode({
    organizationId: user.organizationId, orgName: user.organization.name,
    userId: user.id, userEmail: user.email, userName: user.name,
    purpose, relatedId: paymentId, context,
  });
  return { ok: "Code sent to your email." };
}

/** Soft-reverses a payment (and any deduction it carried) after a mandatory reason + verified OTP. */
async function reverseOnePayment(oid: string, userId: string, paymentId: string, reason: string, auditAction: string) {
  const p = await db.payment.findFirst({ where: { id: paymentId, organizationId: oid }, include: { adjustments: true } });
  if (!p) return { error: "Payment not found." };
  if (p.reversedAt) return { error: "This payment was already reversed." };

  const deductionReversed = p.adjustments.filter((a) => a.type === "DEDUCTION").reduce((a, x) => a + x.amount, 0);

  // Atomic claim + recompute in one transaction: the updateMany's WHERE reversedAt IS NULL means
  // only one concurrent call can actually flip it, so a double-submission (or the same race on
  // correctPaymentAction, which shares this helper) can't have two calls both pass the check
  // above and then both apply the invoice recompute. The invoice's current totals are also re-read
  // fresh INSIDE this transaction (not from a pre-transaction snapshot) so a concurrent payment or
  // reversal on the same invoice can't have its contribution silently overwritten by this call
  // computing from stale numbers.
  const alreadyReversed = await db.$transaction(async (tx) => {
    const { count } = await tx.payment.updateMany({
      where: { id: p.id, reversedAt: null },
      data: { reversedAt: new Date(), reversedById: userId, reversalReason: reason },
    });
    if (count === 0) return true;
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: p.invoiceId } });
    const newPaid = Math.max(0, inv.amountPaid - p.amount);
    const newDeductions = Math.max(0, inv.deductionsTotal - deductionReversed);
    const settled = newPaid + newDeductions >= inv.total && inv.total > 0;
    // A VOID invoice stays VOID no matter what the payment math says — voiding is a deliberate admin
    // action, and reversing a stray payment that was recorded before the void must never silently
    // resurrect the invoice into SENT/PARTIAL/PAID.
    const status = inv.status === "VOID" ? "VOID" : newPaid === 0 && newDeductions === 0 ? "SENT" : !settled ? "PARTIAL" : newDeductions > 0 ? "SETTLED" : "PAID";
    await tx.invoice.update({ where: { id: p.invoiceId }, data: { amountPaid: newPaid, deductionsTotal: newDeductions, status } });
    return false;
  });
  if (alreadyReversed) return { error: "This payment was already reversed." };

  await audit(oid, userId, auditAction, "Invoice", p.invoiceId, `${formatMoney(p.amount)} · ${reason}`);
  return { ok: true as const, invoiceId: p.invoiceId };
}

export async function reversePaymentAction(_: InvState, fd: FormData): Promise<InvState> {
  const user = await requirePermission("payments.manage");
  const oid = user.organizationId;
  const paymentId = String(fd.get("paymentId"));
  const reason = str(fd.get("reason"));
  if (!reason) return { error: "Enter a reason for the reversal." };
  const code = str(fd.get("code"));
  if (!code) return { error: "Enter the verification code sent to your email." };
  const check = await verifyCode({ userId: user.id, purpose: "REVERSE_PAYMENT", relatedId: paymentId, code });
  if (!check.ok) return { error: check.error };

  const result = await reverseOnePayment(oid, user.id, paymentId, reason, "REVERSE_PAYMENT");
  if ("error" in result) return { error: result.error };
  revalidatePath(`/invoices/${result.invoiceId}`);
  revalidatePath("/accounting");
  return { ok: "Payment reversed." };
}

/** "Update a payment": reverses the original (OTP + reason) and records a brand-new linked payment
 *  with the corrected figures — never an in-place edit, so the full history stays intact. */
export async function correctPaymentAction(_: InvState, fd: FormData): Promise<InvState> {
  const user = await requirePermission("payments.manage");
  const oid = user.organizationId;
  const paymentId = String(fd.get("paymentId"));
  const reason = str(fd.get("reason"));
  if (!reason) return { error: "Enter a reason for the correction." };
  const code = str(fd.get("code"));
  if (!code) return { error: "Enter the verification code sent to your email." };
  const check = await verifyCode({ userId: user.id, purpose: "CORRECT_PAYMENT", relatedId: paymentId, code });
  if (!check.ok) return { error: check.error };

  const original = await db.payment.findFirst({ where: { id: paymentId, organizationId: oid } });
  if (!original) return { error: "Payment not found." };

  const amount = parseMoney(fd.get("amount"));
  const paidOn = parseDate(fd.get("paidOn"));
  if (isNaN(amount) || amount <= 0) return { error: "Enter the corrected amount received." };
  if (!paidOn) return { error: "Payment date is required." };
  const method = str(fd.get("method")) ?? "ACH";

  const reversed = await reverseOnePayment(oid, user.id, paymentId, reason, "CORRECT_PAYMENT");
  if ("error" in reversed) return { error: reversed.error };

  const inv = await db.invoice.findFirst({ where: { id: original.invoiceId, organizationId: oid } });
  if (!inv) return { error: "Invoice not found." };

  const deductions = parseAdjustments(fd, "deduction", "DEDUCTION");
  if ("error" in deductions) return { error: deductions.error };
  const additions = parseAdjustments(fd, "additional", "ADDITIONAL");
  if ("error" in additions) return { error: additions.error };
  const deductionsSum = deductions.reduce((a, d) => a + d.amount, 0);
  const additionsSum = additions.reduce((a, d) => a + d.amount, 0);
  const remaining = balanceOf(inv);
  const gap = remaining - amount; // positive = short, negative = overpaid
  if (gap > 0) {
    if (additionsSum > 0) return { error: "There's no excess to explain — this payment is short, not over. Remove the additional amount(s) or use a deduction instead." };
    if (deductionsSum > gap) return { error: `Deductions (${formatMoney(deductionsSum)}) cannot exceed the shortfall of ${formatMoney(gap)}.` };
  } else if (gap < 0) {
    const excess = -gap;
    if (deductionsSum > 0) return { error: "There's no shortfall to deduct — this payment exceeds the balance. Remove the deduction(s) or use an additional amount instead." };
    if (additionsSum !== excess) return { error: `The amount received is ${formatMoney(excess)} above the balance — categorize all of it as additional amount(s) (currently ${formatMoney(additionsSum)} explained).` };
  } else {
    if (deductionsSum > 0 || additionsSum > 0) return { error: "This payment exactly matches the balance — no deduction or additional amount is needed." };
  }

  const result = await recordPayment(oid, original.invoiceId, {
    amount, paidOn: paidOn!, method, reference: str(fd.get("reference")), notes: str(fd.get("notes")),
    recordedById: user.id, correctsPaymentId: original.id, adjustments: [...deductions, ...additions],
  });
  revalidatePath(`/invoices/${original.invoiceId}`);
  revalidatePath("/accounting");
  // The original payment is already reversed at this point, so a failure here must be surfaced
  // loudly rather than reported as success — otherwise the correction silently never happens while
  // the user sees a confirmation, and the invoice is left showing the original (now-reversed)
  // payment's balance as if it were never paid.
  if (!result) return { error: "The invoice could not be found — the original payment was reversed, but no corrected payment was recorded. Record it manually and investigate." };
  if (result.duplicate) return { error: "This looks like the same corrected payment submitted twice — the original was reversed, but a matching payment already existed so a duplicate wasn't created. Check the payment history before retrying." };
  return { ok: "Payment corrected." };
}

/** Send selected DRAFT invoices to their clients (invoice PDF + timesheet PDFs + approved sheets attached). */
export async function sendInvoicesAction(fd: FormData) {
  const user = await requirePermission("invoices.manage");
  const ids = fd.getAll("ids").map(String);
  const drafts = await db.invoice.findMany({ where: { id: { in: ids }, organizationId: user.organizationId, status: "DRAFT" }, select: { id: true } });
  // Each invoice's send is fully independent (its own PDF render, ZIP, and SMTP call) — no shared
  // state between them, so there's no reason to wait on each one before starting the next.
  const results = await Promise.all(drafts.map((d) => emailInvoice(user.organizationId, d.id)));
  const failed = results.filter((r) => r.status === "FAILED").length;
  const sent = results.length - failed;
  await Promise.all(drafts.map((d) => audit(user.organizationId, user.id, "SEND", "Invoice", d.id)));
  revalidatePath("/invoices");
  redirect(`/invoices?status=${failed ? "DRAFT" : "OPEN"}&sent=${sent}${failed ? `&failed=${failed}` : ""}`);
}
