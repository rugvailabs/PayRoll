import "server-only";
import crypto from "crypto";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

// Supabase Storage (S3-compatible) object storage. Local disk doesn't survive a redeploy or a
// second instance on serverless/free-tier hosts, so every environment — including local dev —
// stores uploads here rather than on disk.
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET;
const CONFIG_ERROR = "File storage is not configured (SUPABASE_S3_ENDPOINT/SUPABASE_S3_REGION/SUPABASE_S3_ACCESS_KEY_ID/SUPABASE_S3_SECRET_ACCESS_KEY/SUPABASE_STORAGE_BUCKET).";

const s3 = new S3Client({
  region: process.env.SUPABASE_S3_REGION ?? "us-east-1",
  endpoint: process.env.SUPABASE_S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.SUPABASE_S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.SUPABASE_S3_SECRET_ACCESS_KEY ?? "",
  },
});

// Free-tier object storage is limited (1GB on Supabase's free plan) and a timesheet attachment is
// just a scanned/photographed sheet, which realistically never needs more than a couple MB — capped
// low so a handful of oversized uploads can't eat meaningfully into that quota.
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const ALLOWED: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
};

// Magic-byte signatures for each allowed type — the client-supplied MIME string alone is just a
// claim, so the actual leading bytes are checked too before trusting what a file is.
const MAGIC_BYTES: Record<string, number[]> = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/jpeg": [0xff, 0xd8, 0xff],
};

async function matchesMagicBytes(file: File, mimeType: string): Promise<boolean> {
  const sig = MAGIC_BYTES[mimeType];
  if (!sig) return false;
  const head = new Uint8Array(await file.slice(0, sig.length).arrayBuffer());
  return sig.every((b, i) => head[i] === b);
}

export async function validateUpload(file: File): Promise<string | null> {
  if (!file || file.size === 0) return "Choose a file to upload.";
  if (file.size > MAX_UPLOAD_BYTES) return "File is larger than 3 MB.";
  if (!ALLOWED[file.type]) return "Allowed file types: PDF, PNG, JPG.";
  if (!(await matchesMagicBytes(file, file.type))) return "This file's contents don't match a PDF, PNG, or JPG — it may be mislabeled or corrupted.";
  return null;
}

function objectKey(organizationId: string, storedName: string) {
  if (!/^[a-f0-9]{32}\.[a-z]{3,4}$/.test(storedName) || !/^[a-z0-9]+$/i.test(organizationId)) throw new Error("Invalid file");
  return `${organizationId}/${storedName}`;
}

export async function saveUpload(organizationId: string, file: File) {
  if (!BUCKET) throw new Error(CONFIG_ERROR);
  const storedName = crypto.randomBytes(16).toString("hex") + ALLOWED[file.type];
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: objectKey(organizationId, storedName),
    Body: Buffer.from(await file.arrayBuffer()),
    ContentType: file.type,
  }));
  return storedName;
}

export async function readUpload(organizationId: string, storedName: string) {
  if (!BUCKET) throw new Error(CONFIG_ERROR);
  const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: objectKey(organizationId, storedName) }));
  const bytes = await res.Body!.transformToByteArray();
  return Buffer.from(bytes);
}

export const deleteUpload = (organizationId: string, storedName: string) =>
  BUCKET
    ? s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: objectKey(organizationId, storedName) })).then(() => {}).catch(() => {})
    : Promise.resolve();

/** Reads an org's logo (if one is set) as raw bytes plus its content type, for embedding in PDFs/emails. */
export async function readOrgLogo(org: { id: string; logoFileName: string | null }) {
  if (!org.logoFileName) return null;
  try {
    const bytes = await readUpload(org.id, org.logoFileName);
    return { bytes, mime: org.logoFileName.endsWith(".png") ? "image/png" : "image/jpeg" };
  } catch {
    return null;
  }
}
