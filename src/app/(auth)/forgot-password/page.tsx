import type { Metadata } from "next";
import { ForgotPasswordForm } from "../forms";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ portal?: string }> }) {
  const { portal } = await searchParams;
  return <ForgotPasswordForm portal={portal} />;
}
