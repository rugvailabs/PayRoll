import { db } from "@/lib/db";
import { loadInvoiceForPdf } from "@/lib/invoicing";

/** Public (unauthenticated) invoice PDF for the "pay this invoice" page, keyed by its pay token. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await db.invoice.findFirst({ where: { payToken: token }, select: { id: true, organizationId: true } });
  if (!inv) return new Response("Not found", { status: 404 });
  const loaded = await loadInvoiceForPdf(inv.organizationId, inv.id);
  if (!loaded) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(loaded.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${loaded.inv.invoiceNumber}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
