import type { Metadata } from "next";
import { SettingUpStep } from "@/components/setup/SettingUpStep";

export const metadata: Metadata = { title: "Setting up · Thrive" };

export default function SettingUpPage() {
  return <SettingUpStep />;
}
