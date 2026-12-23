import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { AppChrome } from "@/components/layout/AppChrome";
import { env } from "@/lib/env";
import { SITE_DESCRIPTION, SITE_NAME, pageMetadata } from "@/lib/seo";

// Rounded geometric faces: Quicksand carries headings, labels and tile titles;
// Nunito Sans is the body text. The files live in the repo because Google Fonts
// sometimes answers in a format that crashes Next 14 builds. The "Extra" files
// hold accented letters (as in "Vāranāsi") and load only when one appears.
const body = localFont({
  src: "./fonts/nunito-sans-latin.woff2",
  weight: "400 700",
  variable: "--font-body-latin",
});
const bodyExtra = localFont({
  src: "./fonts/nunito-sans-latin-ext.woff2",
  weight: "400 700",
  variable: "--font-body-extra",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
});

const heading = localFont({
  src: "./fonts/quicksand-latin.woff2",
  weight: "500 700",
  variable: "--font-heading-latin",
});
const headingExtra = localFont({
  src: "./fonts/quicksand-latin-ext.woff2",
  weight: "500 700",
  variable: "--font-heading-extra",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
});

export const metadata: Metadata = {
  ...pageMetadata({ title: SITE_NAME, description: SITE_DESCRIPTION, path: "/" }),
  metadataBase: new URL(env.NEXT_PUBLIC_SITE_URL),
  title: { default: SITE_NAME, template: `%s - ${SITE_NAME}` },
  // Each page sets its own; inheriting "/" would hide the others from Google.
  alternates: undefined,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${body.variable} ${bodyExtra.variable} ${heading.variable} ${headingExtra.variable} bg-[var(--color-bg)] font-[family-name:var(--font-body)] text-[var(--color-text)] antialiased`}
      >
        <AppChrome>{children}</AppChrome>
      </body>
    </html>
  );
}
