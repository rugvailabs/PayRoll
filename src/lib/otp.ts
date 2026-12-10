import "server-only";
import crypto from "crypto";
import { db } from "./db";
import { sendEmail, emailLayout, esc } from "./email";

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;

const hash = (code: string) => crypto.createHash("sha256").update(code).digest("hex");

/**
 * Issues a 6-digit email OTP for a sensitive step-up action (e.g. reversing/correcting a payment)
 * and emails it to the acting user's own account address. Any prior unconsumed code for the same
 * user+purpose+relatedId is invalidated so only the latest one is valid.
 */
export async function issueVerificationCode(opts: {
  organizationId: string;
  orgName: string;
  userId: string;
  userEmail: string;
  userName: string;
  purpose: string;
  relatedId?: string;
  /** Plain-language description of what this code authorizes, e.g. "reversing a $400.00 payment on invoice INV-1023 for Northwind Health". Shown in the email so the recipient knows exactly what they're approving. */
  context?: string;
}) {
  await db.verificationCode.updateMany({
    where: { userId: opts.userId, purpose: opts.purpose, relatedId: opts.relatedId ?? null, consumedAt: null },
    data: { consumedAt: new Date() },
  });

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await db.verificationCode.create({
    data: {
      organizationId: opts.organizationId,
      userId: opts.userId,
      purpose: opts.purpose,
      relatedId: opts.relatedId,
      codeHash: hash(code),
      expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000),
    },
  });

  await sendEmail({
    organizationId: opts.organizationId,
    to: opts.userEmail,
    subject: "Your verification code",
    type: "VERIFICATION_CODE",
    relatedId: opts.relatedId,
    html: emailLayout(
      opts.orgName,
      "Verification code",
      `<p>Hello ${esc(opts.userName)},</p>
       <p>Use this code to confirm ${opts.context ? esc(opts.context) : "the action you just requested"}. It expires in ${CODE_TTL_MINUTES} minutes.</p>
       <p style="font-size:28px;font-weight:700;letter-spacing:4px;margin:16px 0">${esc(code)}</p>
       <p>If you didn't request this, you can ignore this email — no changes have been made without this code.</p>`,
    ),
  });

  return { expiresInMinutes: CODE_TTL_MINUTES };
}

type VerifyResult = { ok: true } | { ok: false; error: string };

/** Verifies and consumes a code. Enforces expiry and a max-attempts lockout. */
export async function verifyCode(opts: {
  userId: string;
  purpose: string;
  relatedId?: string;
  code: string;
}): Promise<VerifyResult> {
  const row = await db.verificationCode.findFirst({
    where: { userId: opts.userId, purpose: opts.purpose, relatedId: opts.relatedId ?? null, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!row) return { ok: false, error: "No verification code was requested. Click \"Send code\" first." };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, error: "Too many incorrect attempts. Request a new code." };
  if (row.expiresAt < new Date()) return { ok: false, error: "That code has expired. Request a new one." };

  if (hash(opts.code.trim()) !== row.codeHash) {
    await db.verificationCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    const left = MAX_ATTEMPTS - (row.attempts + 1);
    return { ok: false, error: left > 0 ? `Incorrect code. ${left} attempt(s) left.` : "Incorrect code. No attempts left — request a new code." };
  }

  // Atomic consume: only succeeds if the row is still unconsumed at write time, so two
  // concurrent submissions of the same correct code can't both pass verification.
  const { count } = await db.verificationCode.updateMany({
    where: { id: row.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (count === 0) return { ok: false, error: "This code was already used. Request a new one." };
  return { ok: true };
}
