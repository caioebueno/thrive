import type { Metadata } from "next";
import { Suspense } from "react";
import { DataStoreScreen } from "@/components/DataStoreScreen";

export const metadata: Metadata = { title: "Data store · Thrive team" };

export default async function DataStorePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <DataStoreScreen id={id} />
    </Suspense>
  );
}
