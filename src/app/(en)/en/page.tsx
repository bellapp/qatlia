import type { Metadata } from 'next';
import LandingPage from '../../landing-page';
import { JsonLd } from '@/components/JsonLd';
import { LANDING_ALTERNATES, LANDING_CURRENCY, LANDING_PATHS, landingJsonLd } from '@/lib/seo';
import { getPublicStats } from '@/lib/stats/public-stats';

export const metadata: Metadata = {
  alternates: { canonical: LANDING_PATHS.en, languages: LANDING_ALTERNATES },
};

// Rebuilt at most once an hour; the key figures themselves are a daily
// snapshot (getPublicStats caches them a day).
export const revalidate = 3600;

export default async function EnglishLandingPage() {
  const stats = await getPublicStats();
  return (
    <>
      <JsonLd blocks={landingJsonLd('en')} />
      {/* Dollars in the server render (and for search engines); a visitor from Morocco then sees dirhams. */}
      <LandingPage homeHref={LANDING_PATHS.en} stats={stats} serverCurrency={LANDING_CURRENCY.en} />
    </>
  );
}
