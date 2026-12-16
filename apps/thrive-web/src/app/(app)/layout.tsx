import type { ReactNode } from "react";
import { AppShell } from "@/components/app/AppShell";

// The signed-in app: every screen here gets the top bar. Setup and auth screens live outside this group.
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
