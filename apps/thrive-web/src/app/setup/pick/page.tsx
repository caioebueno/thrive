import type { Metadata } from "next";
import { PickAssets } from "@/components/setup/PickAssets";

export const metadata: Metadata = { title: "Pick your ad account · Thrive" };

export default function PickPage() {
  return <PickAssets />;
}
