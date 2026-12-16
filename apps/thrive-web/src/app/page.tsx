import { redirect } from "next/navigation";

// TODO: once GET /v1/me exists, send signed-in people to the screen for their onboarding step.
export default function Page(): never {
  redirect("/login");
}
