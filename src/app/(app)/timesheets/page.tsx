import type { Metadata } from "next";
import Link from "next/link";
import { FileArchive } from "lucide-react";
import { Alert, Badge, buttonClass, Card, EmptyState, LinkButton, PageHeader, Tabs } from "@/components/ui";
import { SubmitButton, ToastFire } from "@/components/ui/client";
import { can, requirePermission } from "@/lib/auth";
import { DownloadSelected, SelectAll } from "@/components/select-all";
import { db } from "@/lib/db";
import { addDays, dateToInput, formatDate, formatMinutes, frequencyLabel, fullName, monthRangeFilter, periodFor, todayUtc } from "@/lib/format";
import { bulkApproveAction, raiseAction } from "./actions";
import { SendBackButton } from "./send-back-button";
import { BulkSendBackButton } from "./bulk-send-back-button";

export const metadata: Metadata = { title: "Timesheets" };

export default async function TimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string; client?: string; employee?: string; from?: string; to?: string;
    approved?: string; raiseError?: string; sentBack?: string;
  }>;
}) {
  const user = await requirePermission("timesheets.approve");
  const oid = user.organizationId;
  const { status = "SUBMITTED", client = "", employee = "", from = "", to = "", approved, raiseError, sentBack } = await searchParams;
  const canRaise = can(user.role, "invoices.manage");
  const periodStart = monthRangeFilter(from, to);
  const hideSentBack = { NOT: { status: "DRAFT", sentBackAt: { not: null } } };

  const [counts, readyCount, clients, employees] = await Promise.all([
    db.timesheet.groupBy({ by: ["status"], where: { organizationId: oid, ...hideSentBack }, _count: true }),
    db.timesheet.count({ where: { organizationId: oid, status: "APPROVED", invoiceId: null, ...hideSentBack } }),
    db.client.findMany({ where: { organizationId: oid }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.employee.findMany({ where: { organizationId: oid }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
  ]);
  const countOf = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const isReady = status === "READY";
  const qs = (s: string) =>
    `/timesheets?status=${s}${client ? `&client=${client}` : ""}${employee ? `&employee=${employee}` : ""}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;

  // "Missing": active placements whose last completed period has no submitted/approved timesheet.
  let missing: { key: string; employeeId: string; name: string; code: string; client: string; start: Date; end: Date; frequency: string; status?: string }[] = [];
  if (status === "MISSING") {
    const placements = await db.placement.findMany({
      where: {
        organizationId: oid, status: "ACTIVE", employee: { status: "ACTIVE" },
        ...(client ? { clientId: client } : {}),
        ...(employee ? { employeeId: employee } : {}),
      },
      include: { employee: true, client: true, timesheets: true },
    });
    for (const p of placements) {
      const current = periodFor(p.timesheetFrequency, todayUtc());
      const last = periodFor(p.timesheetFrequency, addDays(current.start, -1));
      if (last.end < p.startDate) continue;
      const ts = p.timesheets.find((t) => dateToInput(t.periodStart) === dateToInput(last.start));
      if (!ts || ts.status === "DRAFT" || ts.status === "REJECTED") {
        missing.push({
          key: p.id, employeeId: p.employeeId, name: fullName(p.employee), code: p.employee.employeeCode,
          client: p.client.name, start: last.start, end: last.end, frequency: p.timesheetFrequency, status: ts?.status,
        });
      }
    }
    missing = missing.sort((a, b) => a.name.localeCompare(b.name));
  }

  const timesheets =
    status === "MISSING"
      ? []
      : await db.timesheet.findMany({
          where: {
            organizationId: oid,
            ...(isReady ? { status: "APPROVED", invoiceId: null } : status !== "ALL" ? { status } : {}),
            ...(client ? { placement: { clientId: client } } : {}),
            ...(employee ? { employeeId: employee } : {}),
            ...(periodStart ? { periodStart } : {}),
            ...hideSentBack,
          },
          include: {
            employee: true,
            placement: { include: { client: true } },
            invoice: { select: { id: true, invoiceNumber: true, status: true } },
            _count: { select: { attachments: true } },
          },
          orderBy: [{ submittedAt: "desc" }, { periodStart: "desc" }],
          take: 300,
        });

  const pendingToasts: { tone: "success" | "error"; message: string }[] = [];
  if (approved) pendingToasts.push({ tone: "success", message: `${approved} timesheet(s) approved.` });
  if (sentBack) pendingToasts.push({ tone: "success", message: `Sent back ${sentBack} timesheet(s) to the employee(s).` });
  if (raiseError)
    pendingToasts.push({
      tone: "error",
      message: raiseError === "none" ? "Select at least one approved timesheet to raise." : raiseError === "permission" ? "You need invoice access to raise." : raiseError,
    });

  return (
    <>
      <PageHeader
        title="Timesheets"
        subtitle="Review submitted timesheets and approve them for invoicing."
        actions={<LinkButton href="/timesheets/new" variant="secondary">+ Enter timesheet</LinkButton>}
      />
      {pendingToasts.length > 0 && <ToastFire toasts={pendingToasts} clearParams={["approved", "sentBack", "raiseError"]} />}
      {(status === "APPROVED" || isReady) && canRaise && (
        <div className="mb-4">
          <Alert tone="info">
            Select approved timesheets and click <b>Raise invoices</b>. This creates a <b>separate draft invoice for each timesheet</b>.
            Nothing is emailed until you review the drafts and send them from Invoices.
          </Alert>
        </div>
      )}
      <Tabs
        active={status}
        tabs={[
          { key: "SUBMITTED", label: "Pending approval", href: qs("SUBMITTED"), count: countOf("SUBMITTED") },
          { key: "APPROVED", label: "Approved", href: qs("APPROVED"), count: countOf("APPROVED") },
          { key: "READY", label: "Ready to invoice", href: qs("READY"), count: readyCount },
          { key: "REJECTED", label: "Rejected", href: qs("REJECTED"), count: countOf("REJECTED") },
          { key: "DRAFT", label: "Drafts", href: qs("DRAFT"), count: countOf("DRAFT") },
          { key: "MISSING", label: "Missing", href: qs("MISSING") },
          { key: "ALL", label: "All", href: qs("ALL") },
        ]}
      />
      <Card>
        <form className="flex flex-wrap gap-2 border-b border-slate-100 p-4">
          <input type="hidden" name="status" value={status} />
          <select name="client" defaultValue={client} className="control max-w-64">
            <option value="">All clients</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select name="employee" defaultValue={employee} className="control max-w-64">
            <option value="">All candidates</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{fullName(e)}</option>)}
          </select>
          <div className="flex items-center gap-1.5">
            <input type="month" name="from" defaultValue={from} aria-label="From month" className="control max-w-40" />
            <span className="text-sm text-slate-400">to</span>
            <input type="month" name="to" defaultValue={to} aria-label="To month" className="control max-w-40" />
          </div>
          <button className="inline-flex h-9 items-center rounded-lg bg-white px-3.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-200 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition hover:bg-slate-50 hover:text-slate-900">Filter</button>
          {(client || employee || from || to) && (
            <Link href={`/timesheets?status=${status}`} className="self-center text-sm text-slate-500 hover:underline">Clear</Link>
          )}
        </form>

        {status === "MISSING" ? (
          missing.length === 0 ? (
            <EmptyState title="Nothing missing" description="Every active placement has submitted its last completed period." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Employee</th><th>Employee ID</th><th>Client</th><th>From</th><th>To</th><th>Frequency</th><th>State</th></tr></thead>
                <tbody>
                  {missing.map((m) => (
                    <tr key={m.key}>
                      <td><Link href={`/employees/${m.employeeId}?tab=timesheets`} className="font-medium hover:text-brand-600">{m.name}</Link></td>
                      <td className="font-mono text-xs">{m.code}</td>
                      <td>{m.client}</td>
                      <td>{formatDate(m.start)}</td>
                      <td>{formatDate(m.end)}</td>
                      <td>{frequencyLabel(m.frequency)}</td>
                      <td>{m.status ? <Badge status={m.status} /> : <Badge status="OVERDUE">Not started</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : timesheets.length === 0 ? (
          <EmptyState
            title={isReady ? "Nothing waiting" : "No timesheets"}
            description={
              status === "SUBMITTED" ? "Nothing is waiting for approval."
              : isReady ? "Every approved timesheet has already been invoiced."
              : undefined
            }
          />
        ) : (
          <form action={status === "APPROVED" || isReady ? raiseAction : bulkApproveAction}>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-8"><SelectAll /></th>
                    <th>Employee name</th><th>From date</th><th>To date</th><th>Submitted on</th>
                    <th className="text-right">Total hours</th><th className="text-right">Billable hours</th>
                    <th>Status</th><th>Client</th><th>Frequency</th><th>Employee ID</th><th>Files</th>
                    <th>View</th><th>Download</th>
                    {status === "APPROVED" && <th>Invoice</th>}
                    {status === "DRAFT" && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {timesheets.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <input type="checkbox" name="ids" value={t.id} className="h-4 w-4" aria-label="Select" />
                      </td>
                      <td><Link href={`/timesheets/${t.id}`} className="font-medium text-slate-900 hover:text-brand-600">{fullName(t.employee)}</Link></td>
                      <td>{formatDate(t.periodStart)}</td>
                      <td>{formatDate(t.periodEnd)}</td>
                      <td>{formatDate(t.submittedAt)}</td>
                      <td className="text-right tabular-nums">{formatMinutes(t.totalMinutes)}</td>
                      <td className="text-right tabular-nums">{formatMinutes(t.billableMinutes)}</td>
                      <td><Badge status={t.status} /></td>
                      <td>{t.placement.client.name}</td>
                      <td>{frequencyLabel(t.placement.timesheetFrequency)}</td>
                      <td className="font-mono text-xs">{t.employee.employeeCode}</td>
                      <td>{t._count.attachments ? `📎 ${t._count.attachments}` : <span className="text-red-500">None</span>}</td>
                      <td><Link href={`/timesheets/${t.id}`} className="text-brand-600 hover:underline">View</Link></td>
                      <td><a href={`/api/timesheets/${t.id}/download`} className="text-brand-600 hover:underline">Download</a></td>
                      {status === "APPROVED" && (
                        <td>
                          {t.invoice ? (
                            <Link href={`/invoices/${t.invoice.id}`} className="inline-flex items-center gap-1.5 font-medium text-brand-600 hover:underline">
                              {t.invoice.invoiceNumber} <Badge status={t.invoice.status} />
                            </Link>
                          ) : <span className="text-xs font-medium text-amber-700">Not invoiced</span>}
                        </td>
                      )}
                      {status === "DRAFT" && (
                        <td>
                          <SendBackButton id={t.id} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-slate-200 bg-white/90 p-4 backdrop-blur">
              <p className="text-xs text-slate-500">
                Select rows to download them together as a ZIP.
                {status === "APPROVED" && canRaise && " Already-invoiced rows are skipped when raising invoices."}
              </p>
              <div className="flex flex-wrap gap-2">
                <DownloadSelected href="/api/export/timesheets-zip" className={buttonClass("secondary")}>
                  <FileArchive size={16} /> Download selected (ZIP)
                </DownloadSelected>
                {status === "SUBMITTED" && <SubmitButton variant="success" pendingText="Approving…" confirm="Approve all selected timesheets?">Approve selected</SubmitButton>}
                {(status === "APPROVED" || isReady) && canRaise && <SubmitButton pendingText="Raising…" confirm="Raise invoices for the selected timesheets?">Raise invoices</SubmitButton>}
                {status === "DRAFT" && <BulkSendBackButton />}
              </div>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
