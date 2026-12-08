import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatMinutes, frequencyLabel, todayUtc } from "@/lib/format";

export const metadata: Metadata = { title: "My Timesheets" };

export default async function MyTimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ submitted?: string; client?: string; year?: string }>;
}) {
  const user = await requireUser();
  if (!user.employee) redirect("/dashboard");
  const { submitted, client = "", year = "" } = await searchParams;
  const eid = user.employee.id;
  const oid = user.organizationId;

  const clients = await db.client.findMany({
    where: { organizationId: oid, placements: { some: { employeeId: eid } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const thisYear = todayUtc().getUTCFullYear();
  const years = Array.from({ length: 7 }, (_, i) => thisYear + 1 - i);

  const timesheets = await db.timesheet.findMany({
    where: {
      employeeId: eid,
      organizationId: oid,
      ...(client ? { placement: { clientId: client } } : {}),
      ...(year
        ? { periodStart: { gte: new Date(Date.UTC(Number(year), 0, 1)), lte: new Date(Date.UTC(Number(year), 11, 31, 23, 59, 59, 999)) } }
        : {}),
    },
    include: { placement: { include: { client: true } } },
    orderBy: { periodStart: "desc" },
  });
  return (
    <>
      <PageHeader title="My timesheets" subtitle="Enter hours, attach the client-approved sheet and submit for approval."
        actions={<LinkButton href="/my/timesheets/new">+ Submit timesheet</LinkButton>} />
      {submitted && <div className="mb-4"><Alert tone="success">Timesheet submitted. You will be notified when it is reviewed.</Alert></div>}
      <Card>
        <form className="flex flex-wrap gap-2 border-b border-slate-100 p-4">
          <select name="client" defaultValue={client} className="control max-w-64">
            <option value="">All clients</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select name="year" defaultValue={year} className="control max-w-32">
            <option value="">All years</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button className="inline-flex h-9 items-center rounded-lg bg-white px-3.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-200 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition hover:bg-slate-50 hover:text-slate-900">Filter</button>
          {(client || year) && (
            <Link href="/my/timesheets" className="self-center text-sm text-slate-500 hover:underline">Clear</Link>
          )}
        </form>
        {timesheets.length === 0 ? (
          <EmptyState
            title={client || year ? "No timesheets match these filters" : "No timesheets yet"}
            description={client || year ? "Try a different client or year." : "Start your first timesheet for the current period."}
            action={!(client || year) && <LinkButton href="/my/timesheets/new">+ Submit timesheet</LinkButton>}
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Client</th><th>From</th><th>To</th><th>Frequency</th><th>Submitted</th><th className="text-right">Total hours</th><th>Status</th><th>View</th><th>Download</th></tr></thead>
              <tbody>
                {timesheets.map((t) => (
                  <tr key={t.id}>
                    <td className="font-medium text-slate-900">{t.placement.client.name}</td>
                    <td>{formatDate(t.periodStart)}</td>
                    <td>{formatDate(t.periodEnd)}</td>
                    <td>{frequencyLabel(t.placement.timesheetFrequency)}</td>
                    <td>{formatDate(t.submittedAt)}</td>
                    <td className="text-right tabular-nums">{formatMinutes(t.totalMinutes)}</td>
                    <td><Badge status={t.status} /></td>
                    <td>
                      <Link href={`/my/timesheets/${t.id}`} className="text-brand-600 hover:underline">
                        {t.status === "DRAFT" || t.status === "REJECTED" ? "Edit" : "View"}
                      </Link>
                    </td>
                    <td>
                      <a href={`/api/timesheets/${t.id}/download`} className="text-brand-600 hover:underline">Download</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
