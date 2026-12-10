import JSZip from "jszip";
import { db } from "@/lib/db";
import { can } from "@/lib/auth";
import { routeUser } from "@/lib/route-auth";
import { timesheetBundle } from "@/lib/documents";
import { dateToInput, todayUtc } from "@/lib/format";

/** ZIP of the selected timesheets: one folder each with its generated PDF plus the attached client-approved files. */
export async function GET(req: Request) {
  const user = await routeUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const ids = new URL(req.url).searchParams.getAll("ids").slice(0, 200);
  if (!ids.length) return new Response("Select at least one timesheet.", { status: 400 });

  const timesheets = await db.timesheet.findMany({
    where: { id: { in: ids }, organizationId: user.organizationId },
    include: { employee: { select: { userId: true } }, placement: { select: { clientId: true } } },
  });
  const allowed = timesheets.filter(
    (t) =>
      can(user.role, "timesheets.approve") ||
      can(user.role, "invoices.manage") ||
      t.employee.userId === user.id ||
      (user.role === "CLIENT" && user.clientId === t.placement.clientId && t.status !== "DRAFT"),
  );
  if (!allowed.length) return new Response("Not found", { status: 404 });

  // Each timesheet's bundle (PDF render + attachments) is independent of the others, so build
  // them concurrently instead of one at a time.
  const bundles = await Promise.all(allowed.map((t) => timesheetBundle(user.organizationId, t.id)));
  const zip = new JSZip();
  bundles.forEach((bundle, i) => {
    if (!bundle || !bundle.files.length) return;
    const pdfName = bundle.files.find((f) => f.contentType === "application/pdf")?.filename;
    const folder = zip.folder(pdfName ? pdfName.replace(/\.pdf$/i, "") : `Timesheet-${i + 1}`)!;
    for (const f of bundle.files) folder.file(f.filename, f.content);
  });
  const data = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="timesheets-${dateToInput(todayUtc())}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
