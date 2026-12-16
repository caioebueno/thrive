import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { ConnectFacebook, type ConnectReason } from "@/components/setup/ConnectFacebook";
import { SetupSteps } from "@/components/setup/SetupSteps";

export const metadata: Metadata = { title: "Connect Facebook · Thrive" };

const REASONS: ConnectReason[] = ["denied", "missing_permissions", "meta_error", "expired"];

// GET /v1/facebook/callback sends failures here with ?reason=.
export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  return (
    <AuthShell aside={<SetupSteps current={1} />} asideLabel="Setup steps">
      <ConnectFacebook reason={REASONS.find((r) => r === reason)} />
    </AuthShell>
  );
}
