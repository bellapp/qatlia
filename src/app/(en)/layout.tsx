import type { Metadata, Viewport } from "next";
import "../globals.css";
import { ClientShell } from "@/components/ClientShell";
import { SITE_NAME } from "@/lib/seo";
import { storeAppInitScript } from "@/lib/store-app";
import { OG_IMAGE, bodyClassName, htmlClassName, sharedMetadata, sharedViewport } from "../site-shell";

export const viewport: Viewport = sharedViewport;

// Each page sets its own title and description; these are the fallback.
export const metadata: Metadata = {
  ...sharedMetadata,
  title: "QatliA | Cutting optimization for woodworkers",
  description: "QatliA turns the photo of a handwritten cut list into a cutting plan, for woodworkers in Morocco.",
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    images: [{ ...OG_IMAGE, alt: "QatliA cutting plan" }],
  },
};

/**
 * Root layout of the English pages (today only the blog, /en/blog). As for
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
