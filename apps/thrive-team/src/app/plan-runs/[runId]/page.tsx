import type { Metadata } from "next";
import { PlanRunScreen } from "@/components/PlanRunScreen";

export const metadata: Metadata = { title: "Agent run · Thrive team" };

export default async function PlanRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return <PlanRunScreen id={runId} />;
}
