import { db } from "@/lib/db";
import { routeStaff } from "@/lib/route-auth";
import { candidateNames } from "@/lib/finance";
import { csvResponse, money, toCsv } from "@/lib/csv";
import { dateToInput, monthRangeFilter, todayUtc } from "@/lib/format";

/** Full transaction ledger as Excel CSV — every payment (active, reversed, or corrected), with its
 *  deductions/additional amounts broken out, using the same filters as the Accounting page's
 *  Transactions tab. */
export async function GET(req: Request) {
  const user = await routeStaff("payments.manage");
  if (!user) return new Response("Forbidden", { status: 403 });
  const p = new URL(req.url).searchParams;
  const client = p.get("client") ?? "";
  const candidate = p.get("candidate") ?? "";
  const from = p.get("from") ?? "";
  const to = p.get("to") ?? "";

  const scopeWhere = {
    ...(client ? { clientId: client } : {}),
    ...(candidate ? { invoice: { timesheets: { some: { employeeId: candidate } } } } : {}),
  };
  const dateRangeWhere = monthRangeFilter(from, to) ? { paidOn: monthRangeFilter(from, to) } : {};

  const payments = await db.payment.findMany({
    where: { organizationId: user.organizationId, ...scopeWhere, ...dateRangeWhere },
    include: {
      client: true,
      adjustments: true,
      invoice: { select: { invoiceNumber: true, timesheets: { select: { employee: { select: { firstName: true, middleName: true, lastName: true } } } } } },
    },
    orderBy: { paidOn: "desc" },
  });

  const body = toCsv(
    ["Date", "Client", "Candidate(s)", "Invoice #", "Method", "Reference", "Amount", "Deductions", "Additional amounts", "Status", "Reason"],
    payments.map((pay) => {
      const deductions = pay.adjustments.filter((a) => a.type === "DEDUCTION").reduce((a, x) => a + x.amount, 0);
      const additional = pay.adjustments.filter((a) => a.type === "ADDITIONAL").reduce((a, x) => a + x.amount, 0);
      const status = pay.reversedAt ? "Reversed" : pay.correctsPaymentId ? "Corrected" : "Active";
      return [
        dateToInput(pay.paidOn), pay.client.name, candidateNames(pay.invoice), pay.invoice.invoiceNumber,
        pay.method, pay.reference ?? "", money(pay.amount), money(deductions), money(additional),
        status, pay.reversedAt ? pay.reversalReason ?? "" : "",
      ];
    }),
  );
  return csvResponse(`accounting-transactions-${dateToInput(todayUtc())}.csv`, body);
}
