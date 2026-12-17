import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { TeamLoginForm } from "@/components/team/TeamLoginForm";

export const metadata: Metadata = { title: "Team sign-in · Thrive", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  link_expired: "That link has expired or was already used. Ask for a new one.",
  not_allowed: "That email isn’t on the team list.",
  not_signed_in: "Sign in to continue.",
};

export default async function TeamLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <AuthShell>
      <TeamLoginForm notice={error ? NOTICES[error] : undefined} />
    </AuthShell>
  );
}
