import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "PlateB",
  description: "Check every campus food order against permission, time and money before you pay.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FC8019" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await headers(); // reading request headers makes this route dynamic, so the per-request CSP nonce is applied
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#faf7f2]">{children}</body>
    </html>
  );
}
