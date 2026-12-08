import JSZip from "jszip";
import { db } from "@/lib/db";
import { can } from "@/lib/auth";
import { routeUser } from "@/lib/route-auth";
import { timesheetBundle } from "@/lib/documents";

/** Zipped download of one timesheet: its generated PDF plus every client-approved file attached to it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await routeUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const ts = await db.timesheet.findFirst({
    where: { id, organizationId: user.organizationId },
    include: { employee: { select: { userId: true } }, placement: { select: { clientId: true } } },
  });
  if (!ts) return new Response("Not found", { status: 404 });
  const allowed =
    can(user.role, "timesheets.approve") ||
    can(user.role, "invoices.manage") ||
    can(user.role, "payroll.manage") ||
    ts.employee.userId === user.id ||
    (user.role === "CLIENT" && user.clientId === ts.placement.clientId && ts.status !== "DRAFT");
  if (!allowed) return new Response("Forbidden", { status: 403 });

  const bundle = await timesheetBundle(user.organizationId, id);
  if (!bundle || !bundle.files.length) return new Response("Not found", { status: 404 });

  const zip = new JSZip();
  for (const f of bundle.files) zip.file(f.filename, f.content);
  const zipBytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });

  const pdfName = bundle.files.find((f) => f.contentType === "application/pdf")?.filename;
  const zipName = pdfName ? pdfName.replace(/\.pdf$/i, ".zip") : `Timesheet-${id}.zip`;

  return new Response(new Uint8Array(zipBytes), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
