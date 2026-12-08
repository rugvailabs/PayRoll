import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FileArchive } from "lucide-react";
import { Alert, Badge, buttonClass, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { DownloadSelected, SelectAll } from "@/components/select-all";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatMinutes, frequencyLabel, monthRangeFilter } from "@/lib/format";

export const metadata: Metadata = { title: "My Timesheets" };

export default async function MyTimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ submitted?: string; client?: string; from?: string; to?: string }>;
}) {
  const user = await requireUser();
  if (!user.employee) redirect("/dashboard");
  const { submitted, client = "", from = "", to = "" } = await searchParams;
  const eid = user.employee.id;
  const oid = user.organizationId;

  const clients = await db.client.findMany({
    where: { organizationId: oid, placements: { some: { employeeId: eid } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const periodStart = monthRangeFilter(from, to);

  const timesheets = await db.timesheet.findMany({
    where: {
      employeeId: eid,
      organizationId: oid,
      ...(client ? { placement: { clientId: client } } : {}),
      ...(periodStart ? { periodStart } : {}),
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
          <div className="flex items-center gap-1.5">
            <input type="month" name="from" defaultValue={from} aria-label="From month" className="control max-w-40" />
            <span className="text-sm text-slate-400">to</span>
            <input type="month" name="to" defaultValue={to} aria-label="To month" className="control max-w-40" />
          </div>
          <button className="inline-flex h-9 items-center rounded-lg bg-white px-3.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-200 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition hover:bg-slate-50 hover:text-slate-900">Filter</button>
          {(client || from || to) && (
            <Link href="/my/timesheets" className="self-center text-sm text-slate-500 hover:underline">Clear</Link>
          )}
        </form>
        {timesheets.length === 0 ? (
          <EmptyState
            title={client || from || to ? "No timesheets match these filters" : "No timesheets yet"}
            description={client || from || to ? "Try a different client or period." : "Start your first timesheet for the current period."}
            action={!(client || from || to) && <LinkButton href="/my/timesheets/new">+ Submit timesheet</LinkButton>}
          />
        ) : (
          <form>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th className="w-8"><SelectAll /></th><th>Client</th><th>From</th><th>To</th><th>Frequency</th><th>Submitted</th><th className="text-right">Total hours</th><th>Status</th><th>View</th><th>Download</th></tr></thead>
                <tbody>
                  {timesheets.map((t) => (
                    <tr key={t.id}>
                      <td><input type="checkbox" name="ids" value={t.id} className="h-4 w-4" aria-label="Select" /></td>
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
            <div className="flex justify-end border-t border-slate-100 p-4">
              <DownloadSelected href="/api/export/timesheets-zip" className={buttonClass("secondary")}>
                <FileArchive size={16} /> Download selected (ZIP)
              </DownloadSelected>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
