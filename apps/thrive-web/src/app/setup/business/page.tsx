import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { BusinessStep } from "@/components/setup/BusinessStep";
import { SetupSteps } from "@/components/setup/SetupSteps";

export const metadata: Metadata = { title: "Your business · Thrive" };

export default function BusinessPage() {
  return (
    <AuthShell aside={<SetupSteps current={2} />} asideLabel="Setup steps">
      <BusinessStep />
    </AuthShell>
  );
}
