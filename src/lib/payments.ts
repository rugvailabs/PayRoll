import "server-only";
import { db } from "./db";
import { audit, notifyClientUsers, notifyRoles } from "./notify";
import { emailLayout, esc, sendEmail } from "./email";
import { formatDate, formatMoney } from "./format";

/**
 * Applies a received payment to an invoice: creates the Payment row, updates the invoice's
 * amountPaid/status, and notifies staff and the client. Shared by the manual "Record payment"
 * form and the automatic Stripe checkout webhook below.
 */
export async function recordPayment(
  organizationId: string,
  invoiceId: string,
  data: { amount: number; paidOn: Date; method: string; reference?: string | null; notes?: string | null; recordedById: string; sendReceipt?: boolean },
) {
  const inv = await db.invoice.findFirst({ where: { id: invoiceId, organizationId }, include: { client: true, organization: true } });
  if (!inv) return null;

  // Idempotency: a webhook can be delivered more than once for the same checkout session.
  if (data.reference) {
    const dup = await db.payment.findFirst({ where: { invoiceId, reference: data.reference } });
    if (dup) return { inv, duplicate: true as const };
  }

  const newPaid = inv.amountPaid + data.amount;
  const status = newPaid >= inv.total ? "PAID" : "PARTIAL";
  await db.$transaction([
    db.payment.create({
      data: {
        organizationId, invoiceId, clientId: inv.clientId, amount: data.amount, paidOn: data.paidOn,
        method: data.method, reference: data.reference ?? null, notes: data.notes ?? null, recordedById: data.recordedById,
      },
    }),
    db.invoice.update({ where: { id: invoiceId }, data: { amountPaid: newPaid, status } }),
  ]);
  await audit(organizationId, data.recordedById, "PAYMENT", "Invoice", invoiceId, formatMoney(data.amount));
  await notifyRoles(organizationId, ["ADMIN", "ACCOUNTANT"], {
    type: "PAYMENT_RECEIVED",
    title: `Payment received: ${inv.client.name}`,
    body: `${formatMoney(data.amount)} on ${inv.invoiceNumber} · ${status === "PAID" ? "paid in full" : `balance ${formatMoney(inv.total - newPaid)}`}`,
    link: `/invoices/${invoiceId}`,
  });
  await notifyClientUsers(organizationId, inv.clientId, {
    type: "PAYMENT_RECEIVED",
    title: `Payment received: ${inv.invoiceNumber}`,
    body: `${formatMoney(data.amount)} received${status === "PAID" ? " · paid in full" : ` · balance ${formatMoney(inv.total - newPaid)}`}`,
    link: `/client/invoices/${invoiceId}`,
  });
  if (data.sendReceipt) {
    await sendEmail({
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
         <p>${status === "PAID" ? "This invoice is now paid in full." : `Remaining balance: <b>${formatMoney(inv.total - newPaid)}</b>.`}</p>`,
      ),
    });
  }
  return { inv, newPaid, status, duplicate: false as const };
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
  await recordPayment(organizationId, invoiceId, {
    amount: session.amount_total,
    paidOn: new Date(),
    method: "CARD",
    reference: typeof session.payment_intent === "string" ? session.payment_intent : session.id,
    notes: "Paid online via Stripe",
    recordedById: "stripe",
    sendReceipt: true,
  });
}
