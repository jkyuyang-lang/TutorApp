import type { Metadata } from "next";
import { Suspense } from "react";
import { Rubik, Geist_Mono } from "next/font/google";
import { Analytics } from "@/components/analytics";
import "./globals.css";

const rubik = Rubik({
  variable: "--font-rubik",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "TutoringHive — Find Expert Tutors for Any Subject",
    template: "%s | TutoringHive",
  },
  description: "Find the right tutor for any subject. Personalized one-on-one sessions with qualified educators — flexible scheduling, progress tracking, and results you can see.",
  keywords: ["tutoring", "online tutoring", "private tutor", "math tutor", "science tutor", "SAT prep", "academic help", "homework help", "one-on-one lessons"],
  openGraph: {
    type: "website",
    siteName: "TutoringHive",
    title: "TutoringHive — Find Expert Tutors for Any Subject",
    description: "Personalized one-on-one sessions with qualified educators. Flexible scheduling, real progress tracking, and results you can see.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${rubik.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <Suspense fallback={null}><Analytics /></Suspense>
        {children}
      </body>
    </html>
  );
}
