import { db } from "@/lib/db";
import { stripe } from "@/lib/billing";
import { balanceOf } from "@/lib/finance";

/** Starts a real Stripe Checkout payment for this invoice and redirects the client there. */
export async function POST(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await db.invoice.findFirst({ where: { payToken: token }, include: { client: true, organization: true } });
  if (!inv) return new Response("Not found", { status: 404 });
  if (inv.status === "VOID") return new Response("This invoice has been voided.", { status: 400 });
  const balance = balanceOf(inv);
  if (balance <= 0) return new Response("This invoice is already paid in full.", { status: 400 });
  if (!process.env.STRIPE_SECRET_KEY) return new Response("Online payment isn't set up yet. Please pay by bank transfer.", { status: 503 });

  const session = await stripe("checkout/sessions", "POST", {
    mode: "payment",
    customer_email: inv.client.billingEmail,
    "line_items[0][price_data][currency]": (inv.organization.currency || "USD").toLowerCase(),
    "line_items[0][price_data][product_data][name]": `Invoice ${inv.invoiceNumber} — ${inv.organization.name}`,
    "line_items[0][price_data][unit_amount]": String(balance),
    "line_items[0][quantity]": "1",
    "metadata[kind]": "invoice_payment",
    "metadata[invoiceId]": inv.id,
    "metadata[organizationId]": inv.organizationId,
    success_url: `${process.env.APP_URL}/pay/${token}?paid=1`,
    cancel_url: `${process.env.APP_URL}/pay/${token}`,
  });
  return Response.redirect(session.url as string, 303);
}
