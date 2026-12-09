import { db } from "@/lib/db";
import { readOrgLogo } from "@/lib/files";

/** Public (unauthenticated) logo image for an organization — embedded in invoice emails and PDFs. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const org = await db.organization.findUnique({ where: { id }, select: { id: true, logoFileName: true } });
  if (!org) return new Response("Not found", { status: 404 });
  const logo = await readOrgLogo(org);
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(logo.bytes), {
    headers: {
      "Content-Type": logo.mime,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
