import type { Metadata } from "next";
import { VisitScreen } from "@/components/VisitScreen";

export const metadata: Metadata = { title: "Visit · Thrive team" };

export default async function VisitPage({ params }: { params: Promise<{ id: string; visitId: string }> }) {
  const { id, visitId } = await params;
  return <VisitScreen storeId={id} visitId={visitId} />;
}
