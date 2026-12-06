"use server";

import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit, notifyRoles } from "@/lib/notify";
import { fullName } from "@/lib/format";

export type CorrectionFormState = { error?: string; ok?: string } | undefined;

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
