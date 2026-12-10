import "server-only";
import { db } from "./db";
import { audit, notifyClientUsers, notifyRoles } from "./notify";
import { emailLayout, esc, sendEmail } from "./email";
import { balanceOf } from "./finance";
import { formatDate, formatMoney } from "./format";

type Adjustment = { type: "DEDUCTION" | "ADDITIONAL"; amount: number; reason: string };

/**
 * Applies a received payment to an invoice: creates the Payment row (plus any deduction/additional
 * adjustments), updates the invoice's amountPaid/deductionsTotal/status, and notifies staff and the
 * client. Shared by the manual "Record payment" form and the automatic Stripe checkout webhook below.
 *
 * `data.amount` is always the actual cash received — never inflated by deductions, never including
 * anything tagged ADDITIONAL beyond what genuinely arrived. Deductions reduce the invoice's effective
 * balance (deductionsTotal) without ever counting as cash; additional amounts are a pure audited
 * annotation and never touch any invoice total.
 */
export async function recordPayment(
  organizationId: string,
  invoiceId: string,
  data: {
    amount: number; paidOn: Date; method: string; reference?: string | null; notes?: string | null;
    recordedById: string; sendReceipt?: boolean; adjustments?: Adjustment[]; correctsPaymentId?: string;
  },
) {
  const inv = await db.invoice.findFirst({ where: { id: invoiceId, organizationId }, include: { client: true, organization: true } });
  if (!inv) return null;

  // Idempotency: a webhook can be delivered more than once for the same checkout session.
  if (data.reference) {
    const dup = await db.payment.findFirst({ where: { invoiceId, reference: data.reference } });
    if (dup) return { inv, duplicate: true as const };
  } else {
    // No reference to key off (common for a manually recorded check/cash payment) — fall back to
    // a short time-window check so a double-click or slow-network retry doesn't record the same
    // payment twice silently.
    const dup = await db.payment.findFirst({
      where: { invoiceId, amount: data.amount, recordedById: data.recordedById, createdAt: { gte: new Date(Date.now() - 10_000) } },
    });
    if (dup) return { inv, duplicate: true as const };
  }

  const adjustments = data.adjustments ?? [];
  const deductionsAdded = adjustments.filter((a) => a.type === "DEDUCTION").reduce((a, x) => a + x.amount, 0);

  const newPaid = inv.amountPaid + data.amount;
  const newDeductions = inv.deductionsTotal + deductionsAdded;
  const settled = newPaid + newDeductions >= inv.total;
  const status = !settled ? "PARTIAL" : newDeductions > 0 ? "SETTLED" : "PAID";
  const balance = Math.max(0, inv.total - newPaid - newDeductions);

  const [payment] = await db.$transaction([
    db.payment.create({
      data: {
        organizationId, invoiceId, clientId: inv.clientId, amount: data.amount, paidOn: data.paidOn,
        method: data.method, reference: data.reference ?? null, notes: data.notes ?? null, recordedById: data.recordedById,
        correctsPaymentId: data.correctsPaymentId ?? null,
        adjustments: adjustments.length
          ? { create: adjustments.map((a) => ({ organizationId, type: a.type, amount: a.amount, reason: a.reason, createdById: data.recordedById })) }
          : undefined,
      },
    }),
    db.invoice.update({ where: { id: invoiceId }, data: { amountPaid: newPaid, deductionsTotal: newDeductions, status } }),
  ]);
  const detail = [
    formatMoney(data.amount),
    ...adjustments.map((a) => `${a.type === "DEDUCTION" ? "deduction" : "additional"} ${formatMoney(a.amount)} (${a.reason})`),
  ].join(" · ");
  await audit(organizationId, data.recordedById, "PAYMENT", "Invoice", invoiceId, detail);
  await notifyRoles(organizationId, ["ADMIN", "ACCOUNTANT"], {
    type: "PAYMENT_RECEIVED",
    title: `Payment received: ${inv.client.name}`,
    body: `${formatMoney(data.amount)} on ${inv.invoiceNumber} · ${settled ? "settled in full" : `balance ${formatMoney(balance)}`}`,
    link: `/invoices/${invoiceId}`,
  });
  await notifyClientUsers(organizationId, inv.clientId, {
    type: "PAYMENT_RECEIVED",
    title: `Payment received: ${inv.invoiceNumber}`,
    body: `${formatMoney(data.amount)} received${settled ? " · paid in full" : ` · balance ${formatMoney(balance)}`}`,
    link: `/client/invoices/${invoiceId}`,
  });
  let receiptFailed = false;
  if (data.sendReceipt) {
    const receipt = await sendEmail({
      organizationId,
      to: inv.client.billingEmail,
      cc: inv.client.billingCcEmails,
      subject: `Payment received — ${inv.invoiceNumber}`,
      type: "PAYMENT_RECEIPT",
      relatedId: invoiceId,
      html: emailLayout(
        inv.organization.name,
        "Thank you for your payment",
        `<p>Hello ${esc(inv.client.billingContactName ?? inv.client.name)},</p>
         <p>We received <b>${formatMoney(data.amount)}</b> on ${formatDate(data.paidOn)} for invoice <b>${esc(inv.invoiceNumber)}</b>.</p>
         <p>${settled ? "This invoice is now paid in full." : `Remaining balance: <b>${formatMoney(balance)}</b>.`}</p>`,
      ),
    });
    receiptFailed = receipt.status === "FAILED";
  }
  return { inv, payment, newPaid, newDeductions, status, duplicate: false as const, receiptFailed };
}

/** Handles a completed one-time Stripe Checkout Session created for an invoice ("Pay this invoice"). */
export async function handleStripeInvoiceCheckout(session: {
  id: string;
  amount_total?: number | null;
  payment_intent?: string | null;
  metadata?: Record<string, string> | null;
}) {
  const invoiceId = session.metadata?.invoiceId;
  const organizationId = session.metadata?.organizationId;
  if (!invoiceId || !organizationId || !session.amount_total) return;
  const amount = session.amount_total;

  // The client can choose to pay more than the invoice's balance (the pay page lets them edit
  // the amount), and the checkout session's price is also fixed the moment they open the pay
  // link — long before they actually complete payment — so the balance can shift before they pay.
  // Re-check the live balance now, right before applying the payment, rather than trusting the
  // frozen checkout amount: any excess over the current balance is recorded as an audited
  // "additional amount" instead of silently inflating invoice revenue.
  const inv = await db.invoice.findFirst({ where: { id: invoiceId, organizationId } });
  const excess = inv ? Math.max(0, amount - balanceOf(inv)) : 0;

  await recordPayment(organizationId, invoiceId, {
    amount,
    paidOn: new Date(),
    method: "CARD",
    reference: typeof session.payment_intent === "string" ? session.payment_intent : session.id,
    notes: "Paid online via Stripe",
    recordedById: "stripe",
    sendReceipt: true,
    adjustments: excess > 0
      ? [{
          type: "ADDITIONAL",
          amount: excess,
          reason: "Amount received exceeds the invoice balance at the time of payment — either the client chose to pay more than was owed, or the balance changed (another payment/deduction) between opening the pay link and completing checkout. Review and update this reason as needed.",
        }]
      : [],
  });
}
