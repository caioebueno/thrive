import type { Metadata } from "next";
import { CompanyScreen } from "@/components/CompanyScreen";

export const metadata: Metadata = { title: "Company · Thrive team" };

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompanyScreen id={id} />;
}
