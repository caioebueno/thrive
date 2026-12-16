import type { Metadata } from "next";
import { AuthHead, AuthLayout } from "@/components/AuthLayout";
import { CheckArt } from "@/components/Art";
import { ResendRow } from "./ResendRow";

export const metadata: Metadata = { title: "Check your email · Thrive" };

type SP = Promise<{ email?: string; from?: string }>;

export default async function CheckEmailPage({ searchParams }: { searchParams: SP }) {
  const { email = "", from } = await searchParams;
  const intent = from === "signup" ? "signup" : "login";
  return (
    <AuthLayout art={<CheckArt />}>
      <AuthHead
        title="Check your email"
        sub={email ? <>We sent a sign-in link to <strong style={{ color: "var(--ink)", fontWeight: 600 }}>{email}</strong>.</> : "We sent you a sign-in link."}
      />
      <ResendRow email={email} intent={intent} />
      <p className="small" style={{ margin: "24px 0 0" }}>Can’t find it? Check spam or promotions.</p>
    </AuthLayout>
  );
}
