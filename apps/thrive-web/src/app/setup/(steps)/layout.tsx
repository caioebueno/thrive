import type { ReactNode } from "react";
import { AuthShell } from "@/components/auth/AuthShell";
import { CurrentSetupSteps } from "@/components/setup/SetupSteps";

// One shell for every setup step: logo, footer and the step list stay on screen while the steps change.
export default function SetupLayout({ children }: { children: ReactNode }) {
  return (
    <AuthShell aside={<CurrentSetupSteps />} asideLabel="Setup steps" steady>
      {children}
    </AuthShell>
  );
}
