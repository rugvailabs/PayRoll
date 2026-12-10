"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/notify";
import { resetToTempPassword, sendInvite } from "@/lib/accounts";
import { deleteUpload, saveUpload } from "@/lib/files";
import { str } from "@/lib/format";

export type SetState = { error?: string; fieldErrors?: Record<string, string>; ok?: string } | undefined;

export type StaffState =
  | { error?: string; fieldErrors?: Record<string, string>; ok?: string; tempPassword?: string; values?: Record<string, string> }
  | undefined;

const STAFF_ROLES = ["MANAGER", "ACCOUNTANT", "ADMIN"];

/** Creates a bare login for internal staff — no Employee, no Placement. */
export async function createStaffAction(_: StaffState, fd: FormData): Promise<StaffState> {
  const admin = await requirePermission("settings.manage");
  const oid = admin.organizationId;
  const fe: Record<string, string> = {};

  const name = str(fd.get("name"));
  const email = str(fd.get("email"));
  const role = str(fd.get("role")) ?? "";
  const credentialMode = str(fd.get("credentialMode")) ?? "INVITE";
  if (!name) fe.name = "Name is required";
  if (!email) fe.email = "Email is required";
  if (!STAFF_ROLES.includes(role)) fe.role = "Choose a role";
  if (email && (await db.user.findFirst({ where: { organizationId: oid, email } })))
    fe.email = "A login with this email already exists";
  if (Object.keys(fe).length) return { fieldErrors: fe, error: "Please fix the highlighted fields.", values: { name: name ?? "", email: email ?? "", role } };

  const u = await db.user.create({
    data: { organizationId: oid, email: email!, name: name!, role, mustChangePassword: true },
  });
  await audit(oid, admin.id, "CREATE", "User", u.id, role);
  revalidatePath("/settings");

  if (credentialMode === "INVITE") {
    await sendInvite(u.id);
    return { ok: `Invite email sent to ${email}.` };
  }
  const pw = await resetToTempPassword(u.id, credentialMode === "TEMP_EMAIL");
  return { ok: credentialMode === "TEMP_EMAIL" ? `Staff login created and credentials emailed to ${email}.` : "Staff login created.", tempPassword: pw };
}

/** Manages any login in the org directly by userId — staff and employee-linked alike. */
export async function manageStaffAction(_: StaffState, fd: FormData): Promise<StaffState> {
  const admin = await requirePermission("settings.manage");
  const oid = admin.organizationId;
  const id = String(fd.get("id"));
  const op = String(fd.get("op"));
  const target = await db.user.findFirst({ where: { id, organizationId: oid } });
  if (!target) return { error: "User not found." };

  switch (op) {
    case "invite":
      await sendInvite(target.id);
      await audit(oid, admin.id, "RESEND_INVITE", "User", id);
      return { ok: `Invite email sent to ${target.email}.` };
    case "temp-email": {
      const pw = await resetToTempPassword(target.id, true);
      await audit(oid, admin.id, "RESET_PASSWORD", "User", id, "emailed");
      return { ok: `New temporary password emailed to ${target.email}.`, tempPassword: pw };
    }
    case "temp-manual": {
      const pw = await resetToTempPassword(target.id, false);
      await audit(oid, admin.id, "RESET_PASSWORD", "User", id, "manual");
      return { ok: "Temporary password generated. Share it with them securely.", tempPassword: pw };
    }
    case "disable":
      if (target.id === admin.id) return { error: "You cannot disable your own login." };
      await db.user.update({ where: { id: target.id }, data: { isActive: false } });
      await audit(oid, admin.id, "DISABLE_LOGIN", "User", id);
      revalidatePath("/settings");
      return { ok: "Login disabled." };
    case "enable":
      await db.user.update({ where: { id: target.id }, data: { isActive: true } });
      await audit(oid, admin.id, "ENABLE_LOGIN", "User", id);
      revalidatePath("/settings");
      return { ok: "Login enabled." };
    case "role": {
      const role = str(fd.get("role")) ?? "";
      if (!STAFF_ROLES.includes(role) && role !== "EMPLOYEE") return { error: "Invalid role." };
      if (target.id === admin.id && role !== "ADMIN") return { error: "You cannot remove your own admin role." };
      await db.user.update({ where: { id: target.id }, data: { role } });
      await audit(oid, admin.id, "CHANGE_ROLE", "User", id, role);
      revalidatePath("/settings");
      return { ok: "Role updated." };
    }
  }
  return { error: "Unknown action." };
}

const LOGO_TYPES = new Set(["image/png", "image/jpeg"]);

export async function saveOrgAction(_: SetState, fd: FormData): Promise<SetState> {
  const user = await requirePermission("settings.manage");
  const fe: Record<string, string> = {};

  const name = str(fd.get("name"));
  if (!name) fe.name = "Organization name is required.";
  const terms = Number(fd.get("defaultTermsDays"));
  if (!Number.isInteger(terms) || terms < 0 || terms > 365) fe.defaultTermsDays = "Must be 0–365 days.";
  const nextNo = Number(fd.get("nextInvoiceNo"));
  if (!Number.isInteger(nextNo) || nextNo < 1) fe.nextInvoiceNo = "Must be a positive number.";
  const offsetsRaw = String(fd.get("reminderOffsets") ?? "");
  const offsets = offsetsRaw.split(",").map((s) => s.trim()).filter(Boolean);
  if (offsets.some((o) => !/^-?\d{1,3}$/.test(o))) fe.reminderOffsets = "Must be numbers separated by commas, e.g. -3,0,7,15,30.";
  if (Object.keys(fe).length) return { fieldErrors: fe, error: "Please fix the highlighted fields." };

  const org = await db.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { logoFileName: true } });
  let logoFileName = org.logoFileName;
  const logoFile = fd.get("logo");
  if (fd.get("removeLogo") === "on") {
    if (logoFileName) await deleteUpload(user.organizationId, logoFileName);
    logoFileName = null;
  } else if (logoFile instanceof File && logoFile.size > 0) {
    if (!LOGO_TYPES.has(logoFile.type)) return { error: "Logo must be a PNG or JPG image." };
    if (logoFile.size > 2 * 1024 * 1024) return { error: "Logo must be smaller than 2 MB." };
    const stored = await saveUpload(user.organizationId, logoFile);
    if (logoFileName) await deleteUpload(user.organizationId, logoFileName);
    logoFileName = stored;
  }

  await db.organization.update({
    where: { id: user.organizationId },
    data: {
      name: name!,
      email: str(fd.get("email")),
      phone: str(fd.get("phone")),
      address: str(fd.get("address")),
      city: str(fd.get("city")),
      state: str(fd.get("state")),
      zip: str(fd.get("zip")),
      taxId: str(fd.get("taxId")),
      invoicePrefix: str(fd.get("invoicePrefix")) ?? "INV-",
      nextInvoiceNo: nextNo,
      defaultTermsDays: terms,
      remindersEnabled: fd.get("remindersEnabled") === "on",
      reminderOffsets: [...new Set(offsets.map(Number))].sort((a, b) => a - b).join(","),
      logoFileName,
      bankName: str(fd.get("bankName")),
      bankAccountName: str(fd.get("bankAccountName")),
      bankAccountNumber: str(fd.get("bankAccountNumber")),
      bankRoutingNumber: str(fd.get("bankRoutingNumber")),
      bankSwiftBic: str(fd.get("bankSwiftBic")),
      bankIban: str(fd.get("bankIban")),
      bankInstructions: str(fd.get("bankInstructions")),
    },
  });
  await audit(user.organizationId, user.id, "UPDATE", "Organization", user.organizationId);
  revalidatePath("/settings");
  return { ok: "Settings saved." };
}

export async function addLookupAction(fd: FormData) {
  const user = await requirePermission("settings.manage");
  const kind = String(fd.get("kind"));
  const name = str(fd.get("name"));
  if (!name) return;
  const data = { organizationId: user.organizationId, name };
  if (kind === "department") await db.department.upsert({ where: { organizationId_name: data }, create: data, update: {} });
  if (kind === "jobTitle") await db.jobTitle.upsert({ where: { organizationId_name: data }, create: data, update: {} });
  revalidatePath("/settings");
}

export async function removeLookupAction(fd: FormData) {
  const user = await requirePermission("settings.manage");
  const kind = String(fd.get("kind"));
  const id = String(fd.get("id"));
  if (kind === "department") await db.department.deleteMany({ where: { id, organizationId: user.organizationId } });
  if (kind === "jobTitle") await db.jobTitle.deleteMany({ where: { id, organizationId: user.organizationId } });
  revalidatePath("/settings");
}
