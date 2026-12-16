import type { Metadata } from "next";
import { BudgetStep } from "@/components/setup/BudgetStep";

export const metadata: Metadata = { title: "Set a budget · Thrive" };

export default function BudgetPage() {
  return <BudgetStep />;
}
