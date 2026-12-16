import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { JournalPlaceholder } from "@/components/JournalPlaceholder";

export const metadata: Metadata = { title: "Thrive" };

// The app home after setup. A placeholder until the daily feed is built.
export default function JournalPage() {
  return (
    <AuthShell>
      <JournalPlaceholder />
    </AuthShell>
  );
}
