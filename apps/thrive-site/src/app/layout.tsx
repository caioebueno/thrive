import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Fraunces, Inter } from "next/font/google";
import { MetaPixel } from "@/components/MetaPixel";
import { Recorder } from "@/components/Recorder";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans", display: "swap" });
// Variable Fraunces with the SOFT and optical-size axes: the wordmark uses weight 560 with "SOFT" 50.
const fraunces = Fraunces({ subsets: ["latin"], axes: ["SOFT", "opsz"], variable: "--font-serif", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://thriveowners.com"),
  title: { default: "Thrive: your AI ad agency", template: "%s · Thrive" },
  description:
    "Thrive builds, tests and improves your Facebook and Instagram ads every day, and tells you each morning what they brought in. 30 days free, then $49 a month.",
  openGraph: { siteName: "Thrive", type: "website" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable}`}>
      <body>
        <Recorder>{children}</Recorder>
        <MetaPixel />
      </body>
    </html>
  );
}
