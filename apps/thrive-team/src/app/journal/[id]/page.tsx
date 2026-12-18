import type { Metadata } from "next";
import { JournalEntryScreen } from "@/components/JournalEntryScreen";

export const metadata: Metadata = { title: "Review entry · Thrive team" };

export default async function JournalEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <JournalEntryScreen id={id} />;
}
