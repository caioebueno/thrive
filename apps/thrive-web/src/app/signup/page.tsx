import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { EmailForm } from "@/components/auth/EmailForm";

export const metadata: Metadata = { title: "Create your account · Thrive" };
export const dynamic = "force-dynamic"; // a new random art on every visit

export default async function SignupPage() {
  return (
    <AuthShell>
      <EmailForm mode="signup" />
    </AuthShell>
  );
}
