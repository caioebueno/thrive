import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { EmailForm } from "@/components/auth/EmailForm";

export const metadata: Metadata = { title: "Log in · Thrive" };
export const dynamic = "force-dynamic";

// GET /v1/auth/verify sends expired or used links here with ?error=link_expired.
const NOTICES: Record<string, string> = {
  link_expired: "That link has expired. We’ll send a new one.",
  not_signed_in: "Log in to continue.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <AuthShell>
      <EmailForm mode="login" notice={error ? NOTICES[error] : undefined} />
    </AuthShell>
  );
}
