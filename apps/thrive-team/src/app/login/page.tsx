import type { Metadata } from "next";
import { LoginScreen } from "@/components/LoginScreen";

export const metadata: Metadata = { title: "Team sign in · Thrive" };
export const dynamic = "force-dynamic";

// thrive-api's verify route sends a used or old link here with ?error=link_expired.
const NOTICES: Record<string, string> = {
  link_expired: "That link has expired or was already used. We’ll send a new one.",
  not_allowed: "That email can’t open the team area any more. Ask an admin to add it again.",
  not_signed_in: "Sign in to continue.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <LoginScreen notice={error ? NOTICES[error] : undefined} />;
}
