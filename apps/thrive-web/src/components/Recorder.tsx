import type { ReactNode } from "react";
import { ThriveRecorder } from "@thriveowners/recorder/react";

// Thrive's own visit recorder for the app, sending to a Thrive data store. It's off unless
// NEXT_PUBLIC_THRIVE_STORE_ID holds a store key (ds_...). NEXT_PUBLIC_THRIVE_API_URL
// can point it at another API; by default it uses the recorder's production endpoint.
const STORE_ID = process.env.NEXT_PUBLIC_THRIVE_STORE_ID?.trim() ?? "";
const ENDPOINT = process.env.NEXT_PUBLIC_THRIVE_API_URL?.trim() || undefined;

export function Recorder({ children }: { children: ReactNode }) {
  if (!STORE_ID) return <>{children}</>;
  return (
    <ThriveRecorder storeId={STORE_ID} endpoint={ENDPOINT}>
      {children}
    </ThriveRecorder>
  );
}
