import type { Metadata, Viewport } from "next";
import "../globals.css";
import { ClientShell } from "@/components/ClientShell";
import { AR_DESCRIPTION, AR_TITLE, SITE_NAME } from "@/lib/seo";
import { storeAppInitScript } from "@/lib/store-app";
import { ar } from "@/i18n/messages/ar";
import { OG_IMAGE, bodyClassName, htmlClassName, sharedMetadata, sharedViewport } from "../site-shell";

export const viewport: Viewport = sharedViewport;

export const metadata: Metadata = {
  ...sharedMetadata,
  title: AR_TITLE,
  description: AR_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: AR_TITLE,
    description: AR_DESCRIPTION,
    locale: "ar_SA",
    alternateLocale: ["ar_MA", "fr_MA", "en_US"],
    images: [{ ...OG_IMAGE, alt: ar.hero.screenshotAlt }],
  },
};

/**
 * Root layout of the standard Arabic landing (/ar-sa), for the Arab countries
 * outside Morocco (owner, 2026-12-14: the Gulf boost read a page written for
 * Morocco). Same rules as /ar: the language is in the URL, so the HTML is
 * served as lang="ar" dir="rtl" without the stored-preference script.
 */
export default function StandardArabicRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={htmlClassName} suppressHydrationWarning>
      <body className={bodyClassName}>
        <script dangerouslySetInnerHTML={{ __html: storeAppInitScript }} />
        <ClientShell pinnedLocale="ar" pinnedVariant="std">{children}</ClientShell>
      </body>
    </html>
  );
}
