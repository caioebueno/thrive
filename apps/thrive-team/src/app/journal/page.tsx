import type { Metadata } from "next";
import { JournalReviewScreen } from "@/components/JournalReviewScreen";

export const metadata: Metadata = { title: "Journal to review · Thrive team" };

export default function JournalPage() {
  return <JournalReviewScreen />;
}
