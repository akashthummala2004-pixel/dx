import type { Metadata, Viewport } from "next";
import { PwaRegister } from "@/components/pwa";
import { UploadGuard } from "@/components/upload-guard";
import { Fraunces, Manrope } from "next/font/google";
import "./globals.css";

const body = Manrope({ variable: "--font-manrope", subsets: ["latin"] });
const display = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["opsz"] });

export const metadata: Metadata = {
  title: "Mind Masters: AI-first school & college platform",
  description: "PDF-to-assessment, knowledge gap heatmaps, Socratic tutor and teacher co-pilot for Indian schools and colleges.",
  applicationName: "Mind Masters",
  appleWebApp: { capable: true, title: "Mind Masters", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0b3f3b",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`}>
      <body className="min-h-screen font-sans">{children}<PwaRegister /><UploadGuard /></body>
    </html>
  );
}
