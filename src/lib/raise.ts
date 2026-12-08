import "server-only";
import { db } from "./db";
import { addDays, todayUtc } from "./format";
import { linesFromTimesheets } from "./invoicing";

/**
 * Bulk "Raise" from approved timesheets: one DRAFT invoice per candidate per client, for
 * timesheets not yet invoiced. Nothing is emailed here; the admin reviews the drafts and sends them.
 */
export async function raiseFromTimesheets(organizationId: string, ids: string[]) {
  const timesheets = await db.timesheet.findMany({
    where: { id: { in: ids }, organizationId, status: "APPROVED", invoiceId: null },
    include: { employee: true, placement: { include: { client: true } } },
    orderBy: [{ employee: { firstName: "asc" } }, { periodStart: "asc" }],
  });
  if (!timesheets.length) return { invoices: 0, skipped: ids.length };

  const today = todayUtc();
  return db.$transaction(async (tx) => {
    const groups = new Map<string, typeof timesheets>();
    for (const t of timesheets) {
      const key = `${t.employeeId}:${t.placement.clientId}`;
      groups.set(key, [...(groups.get(key) ?? []), t]);
    }
    let invoices = 0;
    for (const group of groups.values()) {
      const client = group[0].placement.client;
      const lines = linesFromTimesheets(group);
      const total = lines.reduce((a, l) => a + l.amount, 0);
      if (total <= 0) continue;
      const org = await tx.organization.update({ where: { id: organizationId }, data: { nextInvoiceNo: { increment: 1 } } });
      const inv = await tx.invoice.create({
        data: {
          organizationId,
          clientId: client.id,
          invoiceNumber: `${org.invoicePrefix}${org.nextInvoiceNo - 1}`,
          issueDate: today,
          dueDate: addDays(today, client.paymentTermsDays),
          periodStart: new Date(Math.min(...group.map((t) => t.periodStart.getTime()))),
          periodEnd: new Date(Math.max(...group.map((t) => t.periodEnd.getTime()))),
          subtotal: total,
          total,
          status: "DRAFT",
          lines: { create: lines },
        },
      });
      const claimed = await tx.timesheet.updateMany({
        where: { id: { in: group.map((t) => t.id) }, invoiceId: null },
        data: { invoiceId: inv.id },
      });
      if (claimed.count !== group.length) throw new Error("Some timesheets were invoiced by someone else. Reload and try again.");
      invoices++;
    }
    return { invoices, skipped: ids.length - timesheets.length };
  });
}
