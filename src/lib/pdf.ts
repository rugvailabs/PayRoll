import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { formatDate, formatMinutes, formatMoney } from "./format";

const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.42, 0.45, 0.5);
const BRAND = rgb(0.06, 0.16, 0.29);
const LINE = rgb(0.88, 0.9, 0.93);

type Ctx = { page: PDFPage; font: PDFFont; bold: PDFFont };

// pdf-lib standard fonts only support WinAnsi; strip anything else.
const safe = (s: string | null | undefined) => (s ?? "").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

function text(c: Ctx, s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; right?: boolean } = {}) {
  const size = o.size ?? 10;
  const f = o.bold ? c.bold : c.font;
  const str = safe(s);
  const w = f.widthOfTextAtSize(str, size);
  c.page.drawText(str, { x: o.right ? x - w : x, y, size, font: f, color: o.color ?? INK });
}

function header(c: Ctx, orgName: string, orgLines: string[], title: string, logo?: PDFImage | null) {
  const { width, height } = c.page.getSize();
  c.page.drawRectangle({ x: 0, y: height - 90, width, height: 90, color: BRAND });
  let textX = 40;
  if (logo) {
    const maxDim = 46;
    const scale = Math.min(maxDim / logo.width, maxDim / logo.height, 1);
    const w = logo.width * scale, h = logo.height * scale;
    c.page.drawImage(logo, { x: 40, y: height - 22 - h, width: w, height: h });
    textX = 40 + w + 12;
  }
  text(c, orgName, textX, height - 45, { size: 18, bold: true, color: rgb(1, 1, 1) });
  orgLines.forEach((l, i) => text(c, l, textX, height - 62 - i * 11, { size: 8.5, color: rgb(0.8, 0.85, 0.92) }));
  text(c, title, width - 40, height - 50, { size: 20, bold: true, color: rgb(1, 1, 1), right: true });
}

type Org = {
  name: string; address?: string | null; city?: string | null; state?: string | null; zip?: string | null; email?: string | null; phone?: string | null;
  logo?: { bytes: Uint8Array; mime: string } | null;
  bankName?: string | null; bankAccountName?: string | null; bankAccountNumber?: string | null;
  bankRoutingNumber?: string | null; bankSwiftBic?: string | null; bankIban?: string | null; bankInstructions?: string | null;
};
const orgLines = (o: Org) =>
  [o.address, [o.city, o.state, o.zip].filter(Boolean).join(", "), [o.email, o.phone].filter(Boolean).join("  |  ")].filter((l): l is string => !!l);

async function embedLogo(doc: PDFDocument, logo?: Org["logo"]) {
  if (!logo) return null;
  try {
    return logo.mime === "image/png" ? await doc.embedPng(logo.bytes) : await doc.embedJpg(logo.bytes);
  } catch {
    return null;
  }
}

const bankLines = (o: Org) =>
  [
    o.bankName && `Bank: ${o.bankName}`,
    o.bankAccountName && `Account name: ${o.bankAccountName}`,
    o.bankAccountNumber && `Account number: ${o.bankAccountNumber}`,
    o.bankRoutingNumber && `Routing number: ${o.bankRoutingNumber}`,
    o.bankSwiftBic && `SWIFT/BIC: ${o.bankSwiftBic}`,
    o.bankIban && `IBAN: ${o.bankIban}`,
    o.bankInstructions,
  ].filter((l): l is string => !!l);

export async function invoicePdf(inv: {
  org: Org;
  invoiceNumber: string;
  issueDate: Date;
  dueDate: Date;
  periodStart: Date | null;
  periodEnd: Date | null;
  client: { name: string; billingContactName: string | null; addressLine: string | null; city: string | null; state: string | null; zip: string | null; billingEmail: string };
  lines: { description: string; minutes: number; rate: number; amount: number }[];
  total: number;
  amountPaid: number;
  deductionsTotal?: number;
  notes: string | null;
  termsDays: number;
  payUrl?: string | null;
}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([612, 792]);
  let c: Ctx = { page, font, bold };
  const logoImg = await embedLogo(doc, inv.org.logo);
  header(c, inv.org.name, orgLines(inv.org), "INVOICE", logoImg);

  let y = 670;
  text(c, "BILL TO", 40, y, { size: 8, bold: true, color: MUTED });
  const billLines = [inv.client.name, inv.client.billingContactName, inv.client.addressLine,
    [inv.client.city, inv.client.state, inv.client.zip].filter(Boolean).join(", "), inv.client.billingEmail].filter(Boolean) as string[];
  billLines.forEach((l, i) => text(c, l, 40, y - 15 - i * 13, { size: 10, bold: i === 0 }));

  const meta: [string, string][] = [
    ["Invoice #", inv.invoiceNumber],
    ["Issue date", formatDate(inv.issueDate)],
    ["Due date", formatDate(inv.dueDate)],
    ["Terms", `Net ${inv.termsDays}`],
  ];
  if (inv.periodStart && inv.periodEnd) meta.push(["Service period", `${formatDate(inv.periodStart)} - ${formatDate(inv.periodEnd)}`]);
  meta.forEach(([k, v], i) => {
    text(c, k, 400, y - i * 15, { size: 9, color: MUTED });
    text(c, v, 572, y - i * 15, { size: 9, bold: true, right: true });
  });

  y = 560;
  const drawTableHeader = () => {
    c.page.drawRectangle({ x: 40, y: y - 6, width: 532, height: 22, color: rgb(0.96, 0.97, 0.98) });
    text(c, "DESCRIPTION", 48, y, { size: 8, bold: true, color: MUTED });
    text(c, "HOURS", 400, y, { size: 8, bold: true, color: MUTED, right: true });
    text(c, "RATE", 480, y, { size: 8, bold: true, color: MUTED, right: true });
    text(c, "AMOUNT", 564, y, { size: 8, bold: true, color: MUTED, right: true });
    y -= 26;
  };
  drawTableHeader();
  for (const l of inv.lines) {
    if (y < 140) {
      page = doc.addPage([612, 792]);
      c = { page, font, bold };
      y = 740;
      drawTableHeader();
    }
    const desc = l.description.length > 62 ? l.description.slice(0, 60) + "..." : l.description;
    text(c, desc, 48, y, { size: 9.5 });
    text(c, l.minutes ? formatMinutes(l.minutes) : "", 400, y, { size: 9.5, right: true });
    text(c, l.rate ? formatMoney(l.rate) : "", 480, y, { size: 9.5, right: true });
    text(c, formatMoney(l.amount), 564, y, { size: 9.5, right: true });
    c.page.drawLine({ start: { x: 40, y: y - 8 }, end: { x: 572, y: y - 8 }, thickness: 0.5, color: LINE });
    y -= 22;
  }

  y -= 10;
  const deductionsTotal = inv.deductionsTotal ?? 0;
  const totals: [string, string, boolean][] = [
    ["Total", formatMoney(inv.total), true],
    ["Paid", formatMoney(inv.amountPaid), false],
    ...(deductionsTotal > 0 ? ([["Deductions", formatMoney(deductionsTotal), false]] as [string, string, boolean][]) : []),
    ["Balance due", formatMoney(Math.max(0, inv.total - inv.amountPaid - deductionsTotal)), true],
  ];
  totals.forEach(([k, v, b], i) => {
    text(c, k, 470, y - i * 17, { size: 10, bold: b, color: b ? INK : MUTED, right: true });
    text(c, v, 564, y - i * 17, { size: 10, bold: b, right: true });
  });
  y -= 10 + totals.length * 17 + 10;

  const ensureSpace = (needed: number) => {
    if (y - needed < 56) {
      page = doc.addPage([612, 792]);
      c = { page, font, bold };
      y = 740;
    }
  };

  const bank = bankLines(inv.org);
  if (bank.length) {
    ensureSpace(16 + bank.length * 12);
    text(c, "PAYMENT DETAILS", 40, y, { size: 8, bold: true, color: MUTED });
    y -= 14;
    for (const l of bank) {
      text(c, l.slice(0, 95), 40, y, { size: 9 });
      y -= 12;
    }
    y -= 6;
  }

  if (inv.notes) {
    const notesLines = safe(inv.notes).split(/\r?\n/).slice(0, 4);
    ensureSpace(16 + notesLines.length * 12);
    text(c, "NOTES", 40, y, { size: 8, bold: true, color: MUTED });
    y -= 14;
    for (const l of notesLines) {
      text(c, l.slice(0, 110), 40, y, { size: 9 });
      y -= 12;
    }
  }

  text(c, `Thank you for your business. Please reference ${inv.invoiceNumber} with your payment.`, 40, 40, { size: 8.5, color: MUTED });
  if (inv.payUrl) text(c, `Pay online: ${inv.payUrl}`, 40, 26, { size: 8.5, color: MUTED });
  return doc.save();
}

/** Approved timesheet as a PDF: daily hours table, totals and approval details. */
export async function timesheetPdf(t: {
  org: Org;
  employee: { name: string; code: string };
  clientName: string;
  projectName: string | null;
  periodStart: Date;
  periodEnd: Date;
  status: string;
  days: { date: Date; regularMinutes: number; overtimeMinutes: number }[];
  regularMinutes: number;
  overtimeMinutes: number;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewedBy: string | null;
  attachments: string[];
}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([612, 792]);
  let c: Ctx = { page, font, bold };
  header(c, t.org.name, orgLines(t.org), "TIMESHEET");

  let y = 670;
  const left: [string, string][] = [
    ["Employee", `${t.employee.name} (${t.employee.code})`],
    ["Client", t.clientName],
  ];
  if (t.projectName) left.push(["Project", t.projectName]);
  left.forEach(([k, v], i) => {
    text(c, k, 40, y - i * 15, { size: 9, color: MUTED });
    text(c, v, 110, y - i * 15, { size: 9.5, bold: true });
  });
  const right: [string, string][] = [
    ["Period", `${formatDate(t.periodStart)} - ${formatDate(t.periodEnd)}`],
    ["Status", t.status.charAt(0) + t.status.slice(1).toLowerCase()],
    ["Submitted", t.submittedAt ? formatDate(t.submittedAt) : "-"],
    ["Approved", t.reviewedAt ? `${formatDate(t.reviewedAt)}${t.reviewedBy ? ` by ${t.reviewedBy}` : ""}` : "-"],
  ];
  right.forEach(([k, v], i) => {
    text(c, k, 340, y - i * 15, { size: 9, color: MUTED });
    text(c, v.length > 42 ? v.slice(0, 41) + "..." : v, 572, y - i * 15, { size: 9, bold: true, right: true });
  });

  y = 590;
  const head = () => {
    c.page.drawRectangle({ x: 40, y: y - 6, width: 532, height: 20, color: rgb(0.96, 0.97, 0.98) });
    text(c, "DATE", 48, y, { size: 8, bold: true, color: MUTED });
    text(c, "DAY", 160, y, { size: 8, bold: true, color: MUTED });
    text(c, "REGULAR", 400, y, { size: 8, bold: true, color: MUTED, right: true });
    text(c, "OVERTIME", 480, y, { size: 8, bold: true, color: MUTED, right: true });
    text(c, "TOTAL", 564, y, { size: 8, bold: true, color: MUTED, right: true });
    y -= 22;
  };
  head();
  for (const d of t.days) {
    if (y < 120) {
      page = doc.addPage([612, 792]);
      c = { page, font, bold };
      y = 740;
      head();
    }
    const weekend = d.date.getUTCDay() === 0 || d.date.getUTCDay() === 6;
    if (weekend) c.page.drawRectangle({ x: 40, y: y - 5, width: 532, height: 16, color: rgb(0.985, 0.985, 0.99) });
    text(c, formatDate(d.date), 48, y, { size: 9 });
    text(c, d.date.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" }), 160, y, { size: 9, color: MUTED });
    text(c, d.regularMinutes ? formatMinutes(d.regularMinutes) : "-", 400, y, { size: 9, right: true });
    text(c, d.overtimeMinutes ? formatMinutes(d.overtimeMinutes) : "-", 480, y, { size: 9, right: true });
    const tot = d.regularMinutes + d.overtimeMinutes;
    text(c, tot ? formatMinutes(tot) : "-", 564, y, { size: 9, right: true, bold: !!tot });
    y -= 16;
  }
  y -= 6;
  c.page.drawLine({ start: { x: 40, y: y + 10 }, end: { x: 572, y: y + 10 }, thickness: 0.8, color: LINE });
  text(c, "Total", 48, y - 4, { size: 10, bold: true });
  text(c, formatMinutes(t.regularMinutes), 400, y - 4, { size: 10, bold: true, right: true });
  text(c, formatMinutes(t.overtimeMinutes), 480, y - 4, { size: 10, bold: true, right: true });
  text(c, formatMinutes(t.regularMinutes + t.overtimeMinutes), 564, y - 4, { size: 10, bold: true, right: true });

  if (t.attachments.length) {
    text(c, `Client-approved sheet on file: ${t.attachments.join(", ").slice(0, 100)}`, 40, 60, { size: 8, color: MUTED });
  }
  text(c, "Hours shown are as approved. Generated by " + t.org.name + ".", 40, 40, { size: 8, color: MUTED });
  return doc.save();
}
