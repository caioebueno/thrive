import type { Metadata } from "next";
import { TeamCompanies } from "@/components/team/TeamCompanies";

export const metadata: Metadata = { title: "Companies · Thrive team", robots: { index: false, follow: false } };

export default function TeamCompaniesPage() {
  return <TeamCompanies />;
}
