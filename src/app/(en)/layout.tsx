import type { Metadata, Viewport } from "next";
import "../globals.css";
import { ClientShell } from "@/components/ClientShell";
import { EN_DESCRIPTION, EN_TITLE, SITE_NAME } from "@/lib/seo";
import { storeAppInitScript } from "@/lib/store-app";
import { en } from "@/i18n/messages/en";
import { OG_IMAGE, bodyClassName, htmlClassName, sharedMetadata, sharedViewport } from "../site-shell";

export const viewport: Viewport = sharedViewport;

// The landing's title and description; the blog pages set their own.
export const metadata: Metadata = {
  ...sharedMetadata,
  title: EN_TITLE,
  description: EN_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: EN_TITLE,
    description: EN_DESCRIPTION,
    locale: "en_US",
    alternateLocale: ["fr_MA", "ar_MA"],
    images: [{ ...OG_IMAGE, alt: en.hero.screenshotAlt }],
  },
};

/**
 * Root layout of the English pages: the landing (/en) and the blog. As for
 * /ar, the language is in the URL: the HTML is served as lang="en", and the
 * stored-preference script of the main layout is left out so it cannot
 * switch the page to another language before it paints.
 */
export default function EnglishRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" className={htmlClassName} suppressHydrationWarning>
      <body className={bodyClassName}>
        <script dangerouslySetInnerHTML={{ __html: storeAppInitScript }} />
        <ClientShell pinnedLocale="en">{children}</ClientShell>
      </body>
    </html>
  );
}
