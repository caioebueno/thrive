import type { Metadata } from "next";
import { DataStoresScreen } from "@/components/DataStoresScreen";

export const metadata: Metadata = { title: "Data stores · Thrive team" };

export default function DataStoresPage() {
  return <DataStoresScreen />;
}
