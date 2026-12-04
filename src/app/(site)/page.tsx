import type { Metadata } from 'next';
import LandingPage from '../landing-page';
import { JsonLd } from '@/components/JsonLd';
import { LANDING_ALTERNATES, LANDING_PATHS, landingJsonLd } from '@/lib/seo';
import { getPublicStats } from '@/lib/stats/public-stats';

// Canonical on the home page only: set in the root layout it would make every page
// (atelier, credits…) declare itself a copy of the home page.
export const metadata: Metadata = {
  alternates: { canonical: LANDING_PATHS.fr, languages: LANDING_ALTERNATES },
};

// Rebuilt at most once an hour; the key figures themselves are a daily
// snapshot (getPublicStats caches them a day).
export const revalidate = 3600;

export default async function Page() {
  const stats = await getPublicStats();
  return (
    <>
      <JsonLd blocks={landingJsonLd('fr')} />
      <LandingPage stats={stats} />
    </>
  );
}
