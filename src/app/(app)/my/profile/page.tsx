import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Badge, Card, CardBody, CardHeader, DescList, LinkButton, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate, formatMoney, frequencyLabel, fullName } from "@/lib/format";
import { employmentTypeLabel, workAuthLabel } from "@/lib/options";
import { RequestCorrection } from "./request-correction";

export const metadata: Metadata = { title: "My Profile" };

export default async function MyProfilePage() {
  const user = await requireUser();
  if (!user.employee) redirect("/dashboard");

  const e = await db.employee.findFirstOrThrow({
    where: { id: user.employee.id, organizationId: user.organizationId },
    include: {
      jobTitle: true,
      department: true,
      reportingManager: true,
      placements: { where: { status: "ACTIVE" }, include: { client: true }, orderBy: { startDate: "desc" } },
    },
  });
  const name = fullName(e);

  return (
    <>
      <PageHeader
        title={name}
        subtitle={`${e.employeeCode} · ${e.jobTitle?.name ?? "No job title"}`}
        back={{ href: "/my", label: "My Dashboard" }}
        actions={<LinkButton href="/my/profile/edit">Edit profile</LinkButton>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Employment" />
            <CardBody>
              <DescList
                items={[
                  { label: "Employee status", value: <Badge status={e.status} /> },
                  { label: "Employment type", value: employmentTypeLabel(e.employmentType) },
                  { label: "Department", value: e.department?.name },
                  { label: "Reporting manager", value: e.reportingManager && fullName(e.reportingManager) },
                  { label: "Date of joining", value: formatDate(e.dateOfJoining) },
                  { label: "Classification", value: e.classification === "BILLABLE" ? "Billable" : "Non-billable" },
                  { label: "Work authorization", value: workAuthLabel(e.workAuthorization) },
                  { label: "Payroll ID", value: e.payrollId },
                  { label: "Worker ID", value: e.workerId },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Personal & contact" />
            <CardBody>
              <DescList
                items={[
                  { label: "First name", value: e.firstName },
                  { label: "Middle name", value: e.middleName },
                  { label: "Last name", value: e.lastName },
                  { label: "Short name", value: e.shortName },
                  { label: "Date of birth", value: formatDate(e.dateOfBirth) },
                  { label: "Gender", value: e.gender },
                  { label: "SSN", value: e.ssnLast4 ? `•••-••-${e.ssnLast4}` : null },
                  { label: "Email", value: e.email },
                  { label: "Alternate email", value: e.alternateEmail },
                  { label: "Phone", value: e.phone },
                  { label: "Address", value: [e.addressLine, e.city, e.state, e.zip].filter(Boolean).join(", ") },
                ]}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Pay & bank" />
            <CardBody>
              <DescList
                items={[
                  { label: "Pay type", value: e.payType === "HOURLY" ? "Hourly" : "Salary" },
                  { label: "Default pay rate", value: e.defaultPayRate ? `${formatMoney(e.defaultPayRate)}${e.payType === "HOURLY" ? " / hr" : " / period"}` : null },
                  { label: "Bank", value: e.bankName },
                  { label: "Account", value: e.bankAccountLast4 ? `••••${e.bankAccountLast4}` : null },
                  { label: "Routing", value: e.bankRouting },
                ]}
              />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Current clients" />
            <CardBody className="space-y-3">
              {e.placements.length === 0 && <p className="text-sm text-slate-500">Not assigned to any client.</p>}
              {e.placements.map((p) => (
                <div key={p.id} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-medium text-slate-900">{p.client.name}</p>
                  <p className="text-xs text-slate-500">
                    {p.projectName ?? p.jobTitle ?? "Assignment"} · Since {formatDate(p.startDate)} · {frequencyLabel(p.timesheetFrequency)} timesheets
                  </p>
                </div>
              ))}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Something admin-only wrong?" subtitle="Request a correction from your admin" />
            <CardBody>
              <RequestCorrection />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
