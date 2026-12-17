"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "./api";

export interface TeamMe {
  account_type: "team";
  email: string;
  role: string;
  /** local, staging or production: from thrive-api's DEPLOY_ENV. */
  environment: string;
  /** Only off production, for the admin. */
  can_reset_data: boolean;
}

/** The signed-in team member; sends anyone without a team session to /login. */
export function useTeam(): TeamMe | null {
  const router = useRouter();
  const [me, setMe] = useState<TeamMe | null>(null);
  useEffect(() => {
    api<TeamMe>("/v1/team/me").then((res) => {
      if (res.ok) setMe(res.data);
      else router.replace("/login?error=not_signed_in");
    });
  }, [router]);
  return me;
}
