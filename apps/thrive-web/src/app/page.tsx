import { redirect } from "next/navigation";

// No signed-in app yet: send people to log in.
export default function Page() {
  redirect("/login");
}
