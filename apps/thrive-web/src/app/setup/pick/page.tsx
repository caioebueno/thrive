import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { PickAssets } from "@/components/setup/PickAssets";
import { SetupSteps } from "@/components/setup/SetupSteps";

export const metadata: Metadata = { title: "Pick your ad account · Thrive" };

export default function PickPage() {
  return (
    <AuthShell aside={<SetupSteps current={1} />} asideLabel="Setup steps">
      <PickAssets />
    </AuthShell>
  );
}
