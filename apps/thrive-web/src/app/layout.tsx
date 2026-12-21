import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Fraunces, Inter } from "next/font/google";
import { MetaPixel } from "@/components/MetaPixel";
import { Recorder } from "@/components/Recorder";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-sans" });
const fraunces = Fraunces({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-serif" });

export const metadata: Metadata = {
  title: "Thrive",
  description: "Your ads, explained and handled.",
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
