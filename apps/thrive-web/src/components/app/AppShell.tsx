"use client";

import type { ReactNode } from "react";
import { useMe } from "@/lib/session";
import { TopBar } from "./TopBar";
import s from "./app.module.css";

/** Signed-in frame: sends anyone not done with setup back to their step, then shows the top bar over the page. */
export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe((step) => step === "ready");
  return (
    <div className={s.shell}>
      {me && (
        <>
          <TopBar />
          <main className={s.main}>{children}</main>
        </>
      )}
    </div>
  );
}
