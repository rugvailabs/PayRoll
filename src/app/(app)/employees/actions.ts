"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { resetToTempPassword, sendInvite } from "@/lib/accounts";
import { audit, notifyUsers } from "@/lib/notify";
import { emailLayout, esc, sendEmail } from "@/lib/email";
import { syncSeats } from "@/lib/billing";
import { formatDate, parseDate, parseMoney, str } from "@/lib/format";

// Same sanity ceiling used on the Placements form — catches a fat-fingered extra digit before it
// becomes a permanent line item on an invoice.
const MAX_HOURLY_RATE_CENTS = 1_000_000; // $10,000.00/hr

export type EmployeeFormState =
  | {
      error?: string;
      fieldErrors?: Record<string, string>;
      tempPassword?: string;
      ok?: string;
      createdId?: string;
      values?: Record<string, string>;
    }
  | undefined;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CHANGE_LABELS: Record<string, string> = {
  firstName: "First name", middleName: "Middle name", lastName: "Last name", shortName: "Short name",
  email: "Email", alternateEmail: "Alternate email", phone: "Phone",
  dateOfBirth: "Date of birth", gender: "Gender", ssnLast4: "SSN", ethnicity: "Ethnicity",
  maritalStatus: "Marital status", veteranStatus: "Veteran status",
  addressLine: "Street address", city: "City", state: "State", zip: "ZIP",
  jobTitleId: "Job title", departmentId: "Department", employmentType: "Employment type",
  classification: "Classification", profileType: "Profile type", workAuthorization: "Work authorization",
  category: "Category", reportingManagerId: "Reporting manager", dateOfJoining: "Date of joining",
  payrollId: "Payroll ID", workerId: "Worker ID", payType: "Pay type", defaultPayRate: "Default pay rate",
  bankName: "Bank name", bankAccountLast4: "Bank account", bankRouting: "Routing number", status: "Employee status",
};

/** React resets uncontrolled form fields to their defaultValue after an action runs; echo back what was
 * submitted so a validation error doesn't wipe out everything the user typed. */
function formValues(fd: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") values[k] = v;
  return values;
}

async function nextEmployeeCode(organizationId: string) {
  const count = await db.employee.count({ where: { organizationId } });
  for (let n = count + 1; ; n++) {
    const code = `EMP-${String(n).padStart(4, "0")}`;
    const exists = await db.employee.findFirst({ where: { organizationId, employeeCode: code }, select: { id: true } });
    if (!exists) return code;
  }
}

function parseEmployee(fd: FormData) {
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
  const bankLast4 = str(fd.get("bankAccountLast4"));
  if (bankLast4 && !/^\d{4}$/.test(bankLast4)) fe.bankAccountLast4 = "Enter the last 4 digits";
  const routing = str(fd.get("bankRouting"));
  if (routing && !/^\d{9}$/.test(routing)) fe.bankRouting = "Routing number is 9 digits";
  const payRate = parseMoney(fd.get("defaultPayRate"));
  if (isNaN(payRate)) fe.defaultPayRate = "Enter an amount like 45.00";
  const dob = parseDate(fd.get("dateOfBirth"));
  const doj = parseDate(fd.get("dateOfJoining"));

  return {
    fe,
    data: {
      firstName: firstName ?? "",
      middleName: str(fd.get("middleName")),
      lastName: lastName ?? "",
      shortName: str(fd.get("shortName")),
      email,
      alternateEmail: alt,
      phone: str(fd.get("phone")),
      dateOfBirth: dob,
      ssnLast4: ssn,
      gender: str(fd.get("gender")),
      ethnicity: str(fd.get("ethnicity")),
      maritalStatus: str(fd.get("maritalStatus")),
      veteranStatus: str(fd.get("veteranStatus")),
      jobTitleId: str(fd.get("jobTitleId")),
      departmentId: str(fd.get("departmentId")),
      employmentType: str(fd.get("employmentType")) ?? "W2",
      classification: str(fd.get("classification")) ?? "BILLABLE",
      profileType: str(fd.get("profileType")) ?? "WORKER",
      workAuthorization: str(fd.get("workAuthorization")),
      category: str(fd.get("category")),
      reportingManagerId: str(fd.get("reportingManagerId")),
      dateOfJoining: doj,
      addressLine: str(fd.get("addressLine")),
      city: str(fd.get("city")),
      state: str(fd.get("state")),
      zip: str(fd.get("zip")),
      payrollId: str(fd.get("payrollId")),
      workerId: str(fd.get("workerId")),
      payType: str(fd.get("payType")) ?? "HOURLY",
      defaultPayRate: isNaN(payRate) ? 0 : payRate,
      bankName: str(fd.get("bankName")),
      bankAccountLast4: bankLast4,
      bankRouting: routing,
      status: str(fd.get("status")) ?? "ACTIVE",
      notes: str(fd.get("notes")),
    },
  };
}

/** Make sure referenced records belong to this organization. */
async function checkRefs(organizationId: string, d: { jobTitleId: string | null; departmentId: string | null; reportingManagerId: string | null }) {
  const [jt, dept, mgr] = await Promise.all([
    d.jobTitleId ? db.jobTitle.findFirst({ where: { id: d.jobTitleId, organizationId } }) : true,
    d.departmentId ? db.department.findFirst({ where: { id: d.departmentId, organizationId } }) : true,
    d.reportingManagerId ? db.employee.findFirst({ where: { id: d.reportingManagerId, organizationId } }) : true,
  ]);
  return !!(jt && dept && mgr);
}

export async function createEmployeeAction(_: EmployeeFormState, fd: FormData): Promise<EmployeeFormState> {
  const admin = await requirePermission("employees.manage");
  const oid = admin.organizationId;
  const { fe, data } = parseEmployee(fd);

  let employeeCode = str(fd.get("employeeCode"));
  if (employeeCode && (await db.employee.findFirst({ where: { organizationId: oid, employeeCode } })))
    fe.employeeCode = "This Employee ID is already used";
  if (await db.employee.findFirst({ where: { organizationId: oid, email: data.email } }))
    fe.email = "An employee with this email already exists";

  const createLogin = fd.get("createLogin") === "on";
  const credentialMode = str(fd.get("credentialMode")) ?? "INVITE"; // INVITE | TEMP_EMAIL | TEMP_MANUAL
  if (createLogin && (await db.user.findFirst({ where: { organizationId: oid, email: data.email } })))
    fe.email = "A login with this email already exists";

  // Required initial placement
  const placeClientId = str(fd.get("placementClientId"));
  let placement: null | {
    clientId: string; startDate: Date; billRate: number; payRate: number; otBillRate: number; otPayRate: number;
    timesheetFrequency: string; projectName: string | null; poNumber: string | null;
  } = null;
  if (!placeClientId) {
    fe.placementClientId = "Choose a client";
  } else {
    const client = await db.client.findFirst({ where: { id: placeClientId, organizationId: oid } });
    const startDate = parseDate(fd.get("placementStart")) ?? data.dateOfJoining;
    const billRate = parseMoney(fd.get("placementBillRate"));
    const payRate = parseMoney(fd.get("placementPayRate"));
    const otBill = parseMoney(fd.get("placementOtBillRate"));
    const otPay = parseMoney(fd.get("placementOtPayRate"));
    if (!client) fe.placementClientId = "Choose a client";
    if (!startDate) fe.placementStart = "Start date is required";
    if (isNaN(billRate) || billRate <= 0) fe.placementBillRate = "Enter the bill rate";
    else if (billRate > MAX_HOURLY_RATE_CENTS) fe.placementBillRate = "That rate looks too high — check for an extra digit.";
    if (isNaN(payRate) || payRate <= 0) fe.placementPayRate = "Enter the pay rate";
    else if (payRate > MAX_HOURLY_RATE_CENTS) fe.placementPayRate = "That rate looks too high — check for an extra digit.";
    if (isNaN(otBill)) fe.placementOtBillRate = "Invalid amount";
    else if (otBill > MAX_HOURLY_RATE_CENTS) fe.placementOtBillRate = "That rate looks too high — check for an extra digit.";
    if (isNaN(otPay)) fe.placementOtPayRate = "Invalid amount";
    else if (otPay > MAX_HOURLY_RATE_CENTS) fe.placementOtPayRate = "That rate looks too high — check for an extra digit.";
    if (client && startDate && !isNaN(billRate) && !isNaN(payRate)) {
      placement = {
        clientId: client.id, startDate, billRate, payRate,
        otBillRate: isNaN(otBill) ? 0 : otBill, otPayRate: isNaN(otPay) ? 0 : otPay,
        timesheetFrequency: str(fd.get("placementFrequency")) ?? client.invoiceFrequency,
        projectName: str(fd.get("placementProject")), poNumber: str(fd.get("placementPo")),
      };
    }
  }

  if (!(await checkRefs(oid, data)))
    return { error: "Invalid selection. Please reload the page and try again.", values: formValues(fd) };
  if (Object.keys(fe).length) return { fieldErrors: fe, error: "Please fix the highlighted fields.", values: formValues(fd) };

  employeeCode = employeeCode ?? (await nextEmployeeCode(oid));
  const employee = await db.$transaction(async (tx) => {
    let userId: string | undefined;
    if (createLogin) {
      const u = await tx.user.create({
        data: {
          organizationId: oid,
          email: data.email,
          name: `${data.firstName} ${data.lastName}`,
          role: "EMPLOYEE",
          mustChangePassword: true,
        },
      });
      userId = u.id;
    }
    const emp = await tx.employee.create({ data: { ...data, organizationId: oid, employeeCode: employeeCode!, userId } });
    if (placement) {
      await tx.placement.create({
        data: { ...placement, organizationId: oid, employeeId: emp.id, jobTitle: null },
      });
    }
    return emp;
  });

  await audit(oid, admin.id, "CREATE", "Employee", employee.id, `${data.firstName} ${data.lastName}`);
  await syncSeats(oid);

  let tempPassword: string | undefined;
  if (createLogin && employee.userId) {
    if (credentialMode === "INVITE") await sendInvite(employee.userId);
    else tempPassword = await resetToTempPassword(employee.userId, credentialMode === "TEMP_EMAIL");
  }
  revalidatePath("/employees");
  if (tempPassword) {
    return {
      ok: credentialMode === "TEMP_EMAIL" ? `Employee created and login details emailed to ${data.email}.` : "Employee created with a portal login.",
      tempPassword,
      createdId: employee.id,
    };
  }
  redirect(`/employees/${employee.id}?created=1${createLogin ? "&invited=1" : ""}`);
}

export async function updateEmployeeAction(_: EmployeeFormState, fd: FormData): Promise<EmployeeFormState> {
  const admin = await requirePermission("employees.manage");
  const oid = admin.organizationId;
  const id = String(fd.get("id"));
  const existing = await db.employee.findFirst({ where: { id, organizationId: oid } });
  if (!existing) return { error: "Employee not found." };

  const { fe, data } = parseEmployee(fd);
  const employeeCode = str(fd.get("employeeCode")) ?? existing.employeeCode;
  if (employeeCode !== existing.employeeCode && (await db.employee.findFirst({ where: { organizationId: oid, employeeCode } })))
    fe.employeeCode = "This Employee ID is already used";
  if (data.email !== existing.email && (await db.employee.findFirst({ where: { organizationId: oid, email: data.email } })))
    fe.email = "An employee with this email already exists";
  if (data.reportingManagerId === id) fe.reportingManagerId = "An employee cannot report to themselves";
  if (existing.userId && data.email !== existing.email &&
      (await db.user.findFirst({ where: { organizationId: oid, email: data.email, NOT: { id: existing.userId } } })))
    fe.email = "A login with this email already exists";
  if (!(await checkRefs(oid, data)))
    return { error: "Invalid selection. Please reload the page and try again.", values: formValues(fd) };
  if (Object.keys(fe).length) return { fieldErrors: fe, error: "Please fix the highlighted fields.", values: formValues(fd) };

  const changed: string[] = [];
  for (const k of Object.keys(data) as (keyof typeof data)[]) {
    const before = (existing as unknown as Record<string, unknown>)[k];
    const normBefore = before instanceof Date ? before.toISOString().slice(0, 10) : (before ?? "");
    const after = data[k];
    const normAfter = after instanceof Date ? after.toISOString().slice(0, 10) : (after ?? "");
    if (String(normBefore) !== String(normAfter)) changed.push(CHANGE_LABELS[k] ?? k);
  }

  await db.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id },
      data: {
        ...data,
        employeeCode,
        terminationDate: data.status === "TERMINATED" ? existing.terminationDate ?? new Date() : null,
      },
    });
    if (existing.userId) {
      await tx.user.update({
        where: { id: existing.userId },
        data: {
          email: data.email,
          name: `${data.firstName} ${data.lastName}`,
          // Terminated/inactive employees lose portal access.
          ...(data.status !== "ACTIVE" ? { isActive: false } : {}),
        },
      });
    }
    // A terminated/inactive employee shouldn't keep an ACTIVE placement — otherwise they can
    // still be picked for a new timesheet period, and client/placement lists keep showing them
    // as currently assigned indefinitely.
    if (data.status !== "ACTIVE") {
      await tx.placement.updateMany({
        where: { employeeId: id, status: "ACTIVE" },
        data: { status: "ENDED", endDate: new Date() },
      });
    }
  });
  await audit(oid, admin.id, "UPDATE", "Employee", id);
  if (existing.status !== data.status) await syncSeats(oid);

  // Tell the employee their own profile changed — values are never echoed, only which fields did.
  if (changed.length && existing.userId) {
    const period = formatDate(new Date());
    await notifyUsers(oid, [existing.userId], {
      type: "PROFILE_UPDATED_BY_ADMIN",
      title: "Your profile was updated",
      body: `${admin.name} changed: ${changed.join(", ")}.`,
      link: "/my/profile",
    });
    await sendEmail({
      organizationId: oid,
      to: data.email,
      subject: "Your profile was updated",
      type: "PROFILE_UPDATED_BY_ADMIN",
      relatedId: id,
      html: emailLayout(
        admin.organization.name,
        "Your profile was updated",
        `<p>Hello ${esc(data.firstName)},</p>
         <p>${esc(admin.name)} updated your profile on ${esc(period)}. Changed: <b>${esc(changed.join(", "))}</b>.</p>
         <p>If anything looks wrong, use "Request a correction" on your profile page.</p>`,
        { label: "View your profile", url: `${process.env.APP_URL}/my/profile` },
      ),
    });
  }
  revalidatePath(`/employees/${id}`);
  redirect(`/employees/${id}?updated=1`);
}

/** Login management from the employee profile page. */
export async function manageLoginAction(_: EmployeeFormState, fd: FormData): Promise<EmployeeFormState> {
  const admin = await requirePermission("employees.manage");
  const oid = admin.organizationId;
  const id = String(fd.get("id"));
  const op = String(fd.get("op"));
  const emp = await db.employee.findFirst({ where: { id, organizationId: oid }, include: { user: true } });
  if (!emp) return { error: "Employee not found." };

  if (op === "create") {
    if (emp.user) return { error: "This employee already has a login." };
    if (await db.user.findFirst({ where: { organizationId: oid, email: emp.email } }))
      return { error: "A login with this email already exists." };
    const u = await db.user.create({
      data: { organizationId: oid, email: emp.email, name: `${emp.firstName} ${emp.lastName}`, role: "EMPLOYEE" },
    });
    await db.employee.update({ where: { id }, data: { userId: u.id } });
    const mode = str(fd.get("credentialMode")) ?? "INVITE";
    await audit(oid, admin.id, "CREATE_LOGIN", "Employee", id);
    revalidatePath(`/employees/${id}`);
    if (mode === "INVITE") {
      await sendInvite(u.id);
      return { ok: `Invite email sent to ${emp.email}.` };
    }
    const pw = await resetToTempPassword(u.id, mode === "TEMP_EMAIL");
    return { ok: mode === "TEMP_EMAIL" ? `Login created and credentials emailed to ${emp.email}.` : "Login created.", tempPassword: pw };
  }

  if (!emp.user) return { error: "This employee has no login yet." };

  switch (op) {
    case "invite":
      await sendInvite(emp.user.id);
      await audit(oid, admin.id, "RESEND_INVITE", "Employee", id);
      return { ok: `Invite email sent to ${emp.user.email}.` };
    case "temp-email": {
      const pw = await resetToTempPassword(emp.user.id, true);
      await audit(oid, admin.id, "RESET_PASSWORD", "Employee", id, "emailed");
      return { ok: `New temporary password emailed to ${emp.user.email}.`, tempPassword: pw };
    }
    case "temp-manual": {
      const pw = await resetToTempPassword(emp.user.id, false);
      await audit(oid, admin.id, "RESET_PASSWORD", "Employee", id, "manual");
      return { ok: "Temporary password generated. Share it with the employee securely.", tempPassword: pw };
    }
    case "disable":
      if (emp.user.id === admin.id) return { error: "You cannot disable your own login." };
      await db.user.update({ where: { id: emp.user.id }, data: { isActive: false } });
      await audit(oid, admin.id, "DISABLE_LOGIN", "Employee", id);
      revalidatePath(`/employees/${id}`);
      return { ok: "Login disabled." };
    case "enable":
      await db.user.update({ where: { id: emp.user.id }, data: { isActive: true } });
      await audit(oid, admin.id, "ENABLE_LOGIN", "Employee", id);
      revalidatePath(`/employees/${id}`);
      return { ok: "Login enabled." };
  }
  return { error: "Unknown action." };
}

/** Permanently removes an employee. Only allowed once their login is disabled (or never existed)
 * and they have no placement or timesheet history — otherwise terminate them instead so that
 * history stays intact. */
export async function deleteEmployeeAction(_: EmployeeFormState, fd: FormData): Promise<EmployeeFormState> {
  const admin = await requirePermission("employees.manage");
  const oid = admin.organizationId;
  const id = String(fd.get("id"));
  const emp = await db.employee.findFirst({
    where: { id, organizationId: oid },
    include: {
      user: { select: { id: true, isActive: true } },
      _count: { select: { placements: true, timesheets: true } },
    },
  });
  if (!emp) return { error: "Employee not found." };
  if (emp.user?.id === admin.id) return { error: "You cannot remove your own employee record." };
  if (emp.user?.isActive) return { error: "Disable the employee's login before removing them." };
  const { placements, timesheets } = emp._count;
  if (placements || timesheets) {
    return { error: "This employee has placement or timesheet history and can't be removed. Set their status to Terminated instead." };
  }

  await db.$transaction(async (tx) => {
    await tx.employee.delete({ where: { id } });
    if (emp.user) await tx.user.delete({ where: { id: emp.user.id } });
  });
  await audit(oid, admin.id, "DELETE", "Employee", id, `${emp.firstName} ${emp.lastName}`);
  await syncSeats(oid);
  revalidatePath("/employees");
  redirect("/employees?removed=1");
}

/** Bulk "Resend invite" from the Employees list. Employees without an active login are skipped. */
export async function bulkResendInviteAction(fd: FormData) {
  const admin = await requirePermission("employees.manage");
  const oid = admin.organizationId;
  const ids = fd.getAll("ids").map(String);
  if (!ids.length) redirect("/employees?bulkError=none");

  const employees = await db.employee.findMany({
    where: { id: { in: ids }, organizationId: oid },
    include: { user: { select: { id: true, isActive: true } } },
  });
  let invited = 0, skipped = 0;
  for (const e of employees) {
    if (!e.user?.isActive) { skipped++; continue; }
    await sendInvite(e.user.id);
    await audit(oid, admin.id, "RESEND_INVITE", "Employee", e.id, "bulk");
    invited++;
  }
  redirect(`/employees?bulkInvited=${invited}${skipped ? `&bulkSkipped=${skipped}` : ""}`);
}

/** Bulk "Disable login" from the Employees list. Your own login and already-disabled logins are skipped. */
export async function bulkDisableLoginAction(fd: FormData) {
  const admin = await requirePermission("employees.manage");
  const oid = admin.organizationId;
  const ids = fd.getAll("ids").map(String);
  if (!ids.length) redirect("/employees?bulkError=none");

  const employees = await db.employee.findMany({
    where: { id: { in: ids }, organizationId: oid },
    include: { user: { select: { id: true, isActive: true } } },
  });
  let disabled = 0, skipped = 0;
  for (const e of employees) {
    if (!e.user?.isActive || e.userId === admin.id) { skipped++; continue; }
    await db.user.update({ where: { id: e.user.id }, data: { isActive: false } });
    await audit(oid, admin.id, "DISABLE_LOGIN", "Employee", e.id, "bulk");
    disabled++;
  }
  revalidatePath("/employees");
  redirect(`/employees?bulkDisabled=${disabled}${skipped ? `&bulkSkipped=${skipped}` : ""}`);
}

/**
 * Bulk "Terminate" from the Employees list: sets status to Terminated and disables any login.
 * Your own employee record and already-terminated employees are skipped.
 */
export async function bulkTerminateAction(fd: FormData) {
  const admin = await requirePermission("employees.manage");
  const oid = admin.organizationId;
  const ids = fd.getAll("ids").map(String);
  if (!ids.length) redirect("/employees?bulkError=none");

  const employees = await db.employee.findMany({
    where: { id: { in: ids }, organizationId: oid },
    include: { user: { select: { id: true } } },
  });
  const now = new Date();
  let terminated = 0, skipped = 0;
  for (const e of employees) {
    if (e.userId === admin.id || e.status === "TERMINATED") { skipped++; continue; }
    await db.$transaction([
      db.employee.update({ where: { id: e.id }, data: { status: "TERMINATED", terminationDate: e.terminationDate ?? now } }),
      ...(e.user ? [db.user.update({ where: { id: e.user.id }, data: { isActive: false } })] : []),
      // Same as the single-employee edit: a terminated employee shouldn't keep an ACTIVE placement.
      db.placement.updateMany({ where: { employeeId: e.id, status: "ACTIVE" }, data: { status: "ENDED", endDate: now } }),
    ]);
    await audit(oid, admin.id, "TERMINATE", "Employee", e.id, "bulk");
    terminated++;
  }
  if (terminated) await syncSeats(oid);
  revalidatePath("/employees");
  redirect(`/employees?bulkTerminated=${terminated}${skipped ? `&bulkSkipped=${skipped}` : ""}`);
}
