import type { Metadata } from "next";
import Link from "next/link";
import { AuthHead, AuthLayout } from "@/components/AuthLayout";
import { EmailForm } from "@/components/EmailForm";
import { LoginArt } from "@/components/Art";

export const metadata: Metadata = { title: "Log in · Thrive" };

export default function LoginPage() {
  return (
    <AuthLayout art={<LoginArt />}>
      <AuthHead title="Welcome back" sub="See what your ads did today." />
      <EmailForm intent="login" cta="Email me a sign-in link" busy="Sending link…" />
      <p className="small" style={{ margin: "12px 0 0", fontSize: 12, lineHeight: "16px" }}>No password. We send a link that signs you in.</p>
      <p className="small" style={{ margin: "32px 0 0", color: "var(--ink)" }}>
        New to Thrive? <Link className="lk" href="/signup">Create an account</Link>
      </p>
    </AuthLayout>
  );
}
