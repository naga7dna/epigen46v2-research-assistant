import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "epigen46 v2 — Research, made conversational",
  description:
    "Type a topic. Get an interactive mindmap. Find papers, surface gaps, and turn questions into citable answers — in minutes, not weeks. 460M papers indexed.",
  keywords: [
    "epigen46",
    "research",
    "mindmap",
    "papers",
    "AI research assistant",
    "literature review",
  ],
  icons: {
    icon: [{ url: "/epigen46-logo.png", type: "image/png" }],
    apple: [{ url: "/epigen46-logo.png" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground">
        {children}
        <Toaster />
        <SonnerToaster position="bottom-right" richColors closeButton />
      </body>
    </html>
  );
}
