import type { Metadata } from "next";
import { CompaniesScreen } from "@/components/CompaniesScreen";

export const metadata: Metadata = { title: "Companies · Thrive team" };

export default function CompaniesPage() {
  return <CompaniesScreen />;
}
