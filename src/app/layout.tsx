import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Exo 2 (SIL Open Font License, see fonts/OFL.txt), self-hosted for the geometric headings.
const brandFont = localFont({
  src: "./fonts/exo2-latin.woff2",
  weight: "500 800",
  variable: "--font-brand",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Solver Academy | Points & Performance Hub",
  description: "The secure points, performance, and team operations hub for Solver Academy.",
};

export const viewport: Viewport = {
  themeColor: "#253747",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={brandFont.variable}>
      <body>{children}</body>
    </html>
  );
}
