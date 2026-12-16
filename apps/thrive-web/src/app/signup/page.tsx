import type { Metadata } from "next";
import Link from "next/link";
import { AuthHead, AuthLayout } from "@/components/AuthLayout";
import { EmailForm } from "@/components/EmailForm";
import { SignupArt } from "@/components/Art";

export const metadata: Metadata = { title: "Create your account · Thrive" };

export default function SignupPage() {
  return (
    <AuthLayout art={<SignupArt />}>
      <AuthHead title="Create your account" sub="Free to start. No card needed." />
      <EmailForm intent="signup" cta="Create account" busy="Creating account…" />
      <p className="small" style={{ margin: "12px 0 0", fontSize: 12, lineHeight: "16px" }}>
        By continuing you agree to the <a className="lk" style={{ fontSize: 12 }} href="/terms">Terms</a> and <a className="lk" style={{ fontSize: 12 }} href="/privacy">Privacy policy</a>.
      </p>
      <p className="small" style={{ margin: "32px 0 0", color: "var(--ink)" }}>
        Already have an account? <Link className="lk" href="/login">Log in</Link>
      </p>
    </AuthLayout>
  );
}
