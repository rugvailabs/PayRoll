import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { dateToInput } from "@/lib/format";
import { employeeFormOptions } from "@/app/(app)/employees/data";
import { MyProfileEditForm } from "./form";

export const metadata: Metadata = { title: "Edit My Profile" };

export default async function EditMyProfilePage() {
  const user = await requireUser();
  if (!user.employee) redirect("/dashboard");

  const e = await db.employee.findFirstOrThrow({ where: { id: user.employee.id, organizationId: user.organizationId } });
  const opts = await employeeFormOptions(user.organizationId, e.id);

  const defaults: Record<string, string> = {
    firstName: e.firstName, middleName: e.middleName ?? "", lastName: e.lastName, shortName: e.shortName ?? "",
    dateOfBirth: dateToInput(e.dateOfBirth), gender: e.gender ?? "", ssnLast4: e.ssnLast4 ?? "",
    ethnicity: e.ethnicity ?? "", maritalStatus: e.maritalStatus ?? "", veteranStatus: e.veteranStatus ?? "",
    email: e.email, alternateEmail: e.alternateEmail ?? "", phone: e.phone ?? "",
    addressLine: e.addressLine ?? "", city: e.city ?? "", state: e.state ?? "", zip: e.zip ?? "",
    jobTitleId: e.jobTitleId ?? "", departmentId: e.departmentId ?? "", employmentType: e.employmentType,
    reportingManagerId: e.reportingManagerId ?? "", dateOfJoining: dateToInput(e.dateOfJoining),
    workAuthorization: e.workAuthorization ?? "", category: e.category ?? "",
    classification: e.classification, profileType: e.profileType,
    payrollId: e.payrollId ?? "", workerId: e.workerId ?? "",
  };

  return (
    <>
      <PageHeader title="Edit my profile" subtitle="Keep your details up to date." back={{ href: "/my/profile", label: "My Profile" }} />
      <MyProfileEditForm defaults={defaults} jobTitles={opts.jobTitles} departments={opts.departments} managers={opts.managers} />
    </>
  );
}
