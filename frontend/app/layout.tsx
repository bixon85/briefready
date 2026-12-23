import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BriefReady — Evidence-first scope intelligence",
  description: "AI proposes. Evidence validates. Humans approve.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: browser extensions (e.g. ColorZilla adds
    // cz-shortcut-listen) mutate <body> before React loads; that is not an
    // application mismatch and must not surface as a hydration error.
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
