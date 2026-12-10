import type { Metadata } from "next";
import { Alert, Badge, Card, CardBody, CardHeader, DescList } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDate, formatMoney } from "@/lib/format";
import { balanceOf, displayStatus } from "@/lib/finance";
import { PayForm } from "./pay-form";

export const metadata: Metadata = { title: "Pay invoice" };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg">{children}</div>
    </div>
  );
}

export default async function PayInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ paid?: string; amountError?: string }>;
}) {
  const { token } = await params;
  const { paid, amountError } = await searchParams;
  const inv = await db.invoice.findFirst({
    where: { payToken: token },
    include: { client: true, organization: true },
  });

  if (!inv) {
    return (
      <Shell>
        <Card><CardBody><p className="text-sm text-slate-600">This payment link isn&apos;t valid. Please contact the company that sent you the invoice.</p></CardBody></Card>
      </Shell>
    );
  }

  const org = inv.organization;
  const st = displayStatus(inv);
  const balance = balanceOf(inv);
  const bank = [
    org.bankName && ["Bank", org.bankName],
    org.bankAccountName && ["Account name", org.bankAccountName],
    org.bankAccountNumber && ["Account number", org.bankAccountNumber],
    org.bankRoutingNumber && ["Routing number", org.bankRoutingNumber],
    org.bankSwiftBic && ["SWIFT/BIC", org.bankSwiftBic],
    org.bankIban && ["IBAN", org.bankIban],
  ].filter((l): l is [string, string] => !!l);

  return (
    <Shell>
      <div className="mb-5 flex items-center gap-3">
        {org.logoFileName && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/org/${org.id}/logo`} alt="" className="h-9 w-9 rounded object-contain" />
        )}
        <span className="text-lg font-semibold text-slate-900">{org.name}</span>
      </div>
      <Card className="mb-6">
        <CardHeader title={`Invoice ${inv.invoiceNumber}`} subtitle={`Issued ${formatDate(inv.issueDate)} · Due ${formatDate(inv.dueDate)}`} actions={<Badge status={st} />} />
        <CardBody>
          <DescList
            items={[
              { label: "Billed to", value: inv.client.name },
              { label: "Total", value: formatMoney(inv.total) },
              { label: "Paid so far", value: formatMoney(inv.amountPaid) },
              { label: "Balance due", value: <span className="text-lg font-semibold text-slate-900">{formatMoney(balance)}</span> },
            ]}
          />
          <a href={`/api/pay/${token}/pdf`} target="_blank" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">
            Download invoice PDF
          </a>
        </CardBody>
      </Card>

      {inv.status === "VOID" ? (
        <Card><CardBody><p className="text-sm text-slate-600">This invoice has been voided and does not need to be paid.</p></CardBody></Card>
      ) : balance <= 0 ? (
        <Card><CardBody><p className="text-sm text-emerald-700">This invoice has been paid in full. Thank you!</p></CardBody></Card>
      ) : (
        <>
          {paid && (
            <div className="mb-6">
              <Alert tone="success">Payment submitted! It can take a few seconds to show as received here.</Alert>
            </div>
          )}
          {amountError && (
            <div className="mb-6">
              <Alert tone="error">Enter a valid amount greater than $0.00.</Alert>
            </div>
          )}
          {process.env.STRIPE_SECRET_KEY && (
            <Card className="mb-6">
              <CardBody>
                <PayForm token={token} balance={balance} />
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Or pay by bank transfer" subtitle={`Please reference invoice ${inv.invoiceNumber} with your payment.`} />
            <CardBody>
              {bank.length ? (
                <DescList items={bank.map(([label, value]) => ({ label, value }))} />
              ) : (
                <p className="text-sm text-slate-600">
                  Contact {org.email ?? org.name} for payment instructions.
                </p>
              )}
              {org.bankInstructions && <p className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{org.bankInstructions}</p>}
            </CardBody>
          </Card>
        </>
      )}
    </Shell>
  );
}
