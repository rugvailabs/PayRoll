"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit, notifyRoles } from "@/lib/notify";
import { fullName, parseDate, str } from "@/lib/format";

export type CorrectionFormState = { error?: string; ok?: string } | undefined;

export type ProfileFormState = { error?: string; fieldErrors?: Record<string, string>; ok?: string; values?: Record<string, string> } | undefined;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CHANGE_LABELS: Record<string, string> = {
  firstName: "First name", middleName: "Middle name", lastName: "Last name", shortName: "Short name",
  dateOfBirth: "Date of birth", gender: "Gender", ssnLast4: "SSN", ethnicity: "Ethnicity",
  maritalStatus: "Marital status", veteranStatus: "Veteran status",
  email: "Email", alternateEmail: "Alternate email", phone: "Phone",
  addressLine: "Street address", city: "City", state: "State", zip: "ZIP",
  jobTitleId: "Job title", departmentId: "Department", employmentType: "Employment type",
  reportingManagerId: "Reporting manager", dateOfJoining: "Date of joining", workAuthorization: "Work authorization",
  category: "Category", classification: "Classification", profileType: "Profile type",
  payrollId: "Payroll ID", workerId: "Worker ID",
};

/** The employee edits their own profile directly (everything except employee ID, status/lifecycle,
 * and pay & bank, which stay admin-controlled); the admin is just notified of what changed. */
export async function updateMyProfileAction(_: ProfileFormState, fd: FormData): Promise<ProfileFormState> {
  const user = await requireUser();
  if (!user.employee) return { error: "No employee profile found." };
  const oid = user.organizationId;
  const id = user.employee.id;
  const existing = await db.employee.findFirstOrThrow({ where: { id, organizationId: oid } });

  const fe: Record<string, string> = {};
  const firstName = str(fd.get("firstName"));
  const lastName = str(fd.get("lastName"));
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!firstName) fe.firstName = "First name is required";
  if (!lastName) fe.lastName = "Last name is required";
  if (!EMAIL_RE.test(email)) fe.email = "Enter a valid email";
  const alt = str(fd.get("alternateEmail"));
  if (alt && !EMAIL_RE.test(alt)) fe.alternateEmail = "Enter a valid email";
  const ssn = str(fd.get("ssnLast4"));
  if (ssn && !/^\d{4}$/.test(ssn)) fe.ssnLast4 = "Enter the last 4 digits";
  const reportingManagerId = str(fd.get("reportingManagerId"));
  if (reportingManagerId === id) fe.reportingManagerId = "You cannot report to yourself";

  if (email !== existing.email && (await db.employee.findFirst({ where: { organizationId: oid, email, NOT: { id } } })))
    fe.email = "Another employee already uses this email";
  if (existing.userId && email !== existing.email &&
      (await db.user.findFirst({ where: { organizationId: oid, email, NOT: { id: existing.userId } } })))
    fe.email = "A login with this email already exists";

  const data = {
    firstName: firstName ?? "",
    middleName: str(fd.get("middleName")),
    lastName: lastName ?? "",
    shortName: str(fd.get("shortName")),
    email,
    alternateEmail: alt,
    phone: str(fd.get("phone")),
    dateOfBirth: parseDate(fd.get("dateOfBirth")),
    ssnLast4: ssn,
    gender: str(fd.get("gender")),
    ethnicity: str(fd.get("ethnicity")),
    maritalStatus: str(fd.get("maritalStatus")),
    veteranStatus: str(fd.get("veteranStatus")),
    jobTitleId: str(fd.get("jobTitleId")),
    departmentId: str(fd.get("departmentId")),
    employmentType: str(fd.get("employmentType")) ?? existing.employmentType,
    reportingManagerId,
    dateOfJoining: parseDate(fd.get("dateOfJoining")),
    workAuthorization: str(fd.get("workAuthorization")),
    category: str(fd.get("category")),
    classification: str(fd.get("classification")) ?? existing.classification,
    profileType: str(fd.get("profileType")) ?? existing.profileType,
    addressLine: str(fd.get("addressLine")),
    city: str(fd.get("city")),
    state: str(fd.get("state")),
    zip: str(fd.get("zip")),
    payrollId: str(fd.get("payrollId")),
    workerId: str(fd.get("workerId")),
  };

  const [jt, dept, mgr] = await Promise.all([
    data.jobTitleId ? db.jobTitle.findFirst({ where: { id: data.jobTitleId, organizationId: oid } }) : true,
    data.departmentId ? db.department.findFirst({ where: { id: data.departmentId, organizationId: oid } }) : true,
    data.reportingManagerId ? db.employee.findFirst({ where: { id: data.reportingManagerId, organizationId: oid } }) : true,
  ]);
  const values = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  if (!(jt && dept && mgr)) return { error: "Invalid selection. Please reload the page and try again.", values };
  if (Object.keys(fe).length) return { fieldErrors: fe, error: "Please fix the highlighted fields.", values };

  const changed: string[] = [];
  for (const k of Object.keys(data) as (keyof typeof data)[]) {
    const before = (existing as unknown as Record<string, unknown>)[k];
    const normBefore = before instanceof Date ? before.toISOString().slice(0, 10) : (before ?? "");
    const after = data[k];
    const normAfter = after instanceof Date ? after.toISOString().slice(0, 10) : (after ?? "");
    if (String(normBefore) !== String(normAfter)) changed.push(CHANGE_LABELS[k] ?? k);
  }

  await db.$transaction(async (tx) => {
    await tx.employee.update({ where: { id }, data });
    if (existing.userId) {
      const nameChanged = `${data.firstName} ${data.lastName}` !== `${existing.firstName} ${existing.lastName}`;
      if (email !== existing.email || nameChanged) {
        await tx.user.update({ where: { id: existing.userId }, data: { ...(email !== existing.email ? { email } : {}), ...(nameChanged ? { name: `${data.firstName} ${data.lastName}` } : {}) } });
      }
    }
  });

  if (changed.length) {
    await notifyRoles(oid, ["ADMIN", "MANAGER"], {
      type: "PROFILE_SELF_UPDATED",
      title: `${fullName(data)} updated their profile`,
      body: `Changed: ${changed.join(", ")}.`,
      link: `/employees/${id}`,
    });
    await audit(oid, user.id, "UPDATE_PROFILE", "Employee", id, changed.join(", "));
  }
  revalidatePath("/my/profile");
  revalidatePath(`/employees/${id}`);
  return { ok: "Your profile was updated." };
}

export async function requestCorrectionAction(_: CorrectionFormState, fd: FormData): Promise<CorrectionFormState> {
  const user = await requireUser();
  if (!user.employee) return { error: "No employee profile found." };

  const message = String(fd.get("message") ?? "").trim();
  if (!message) return { error: "Describe what needs to be corrected." };
  if (message.length > 2000) return { error: "Keep it under 2000 characters." };

  await notifyRoles(user.organizationId, ["ADMIN", "MANAGER"], {
    type: "PROFILE_CORRECTION",
    title: `${fullName(user.employee)} requested a profile correction`,
    body: message,
    link: `/employees/${user.employee.id}/edit`,
  });
  await audit(user.organizationId, user.id, "REQUEST_CORRECTION", "Employee", user.employee.id, message);

  return { ok: "Your request was sent to the admin team." };
}
