import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { BudgetStep } from "@/components/setup/BudgetStep";
import { SetupSteps } from "@/components/setup/SetupSteps";

export const metadata: Metadata = { title: "Set a budget · Thrive" };

export default function BudgetPage() {
  return (
    <AuthShell aside={<SetupSteps current={3} />} asideLabel="Setup steps">
      <BudgetStep />
    </AuthShell>
  );
}
