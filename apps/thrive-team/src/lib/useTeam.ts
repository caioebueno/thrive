"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "./api";

/** The signed-in staff email; sends anyone without a team session to /login. */
export function useTeamEmail(): string | null {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    api<{ email: string }>("/v1/team/me").then((res) => {
      if (res.ok) setEmail(res.data.email);
      else router.replace("/login?error=not_signed_in");
    });
  }, [router]);
  return email;
}
