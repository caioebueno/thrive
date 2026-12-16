import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { CheckEmail } from "@/components/auth/CheckEmail";

export const metadata: Metadata = { title: "Check your email · Thrive" };
export const dynamic = "force-dynamic";

export default async function CheckEmailPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return (
    <AuthShell>
      <CheckEmail from={from === "signup" ? "signup" : "login"} />
    </AuthShell>
  );
}
