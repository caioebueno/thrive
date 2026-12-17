import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";

export const metadata: Metadata = {
  title: "Thrive · You run the business. Thrive runs the ads.",
  description: "Set a weekly budget. Thrive builds your Facebook and Instagram ads, keeps improving them, and tells you every morning what changed and why.",
};

// TODO: once GET /v1/me exists, send signed-in people to their Journal instead.
export default function Page() {
  return <Landing />;
}
