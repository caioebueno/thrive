import type { Metadata } from "next";
import { BusinessStep } from "@/components/setup/BusinessStep";

export const metadata: Metadata = { title: "Your business · Thrive" };

export default function BusinessPage() {
  return <BusinessStep />;
}
