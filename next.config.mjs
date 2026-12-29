/**
 * Short links the WhatsApp bot sends (src/lib/whatsapp/copy.ts): each opens
 * its page with the WhatsApp tag, so a sign-up is still traced back to the bot
 * (src/lib/acquisition.ts). Temporary (307), so a target can change later.
 */
const WHATSAPP_SHORT_LINKS = [
  { source: '/wa', destination: '/?utm_source=whatsapp' },
  { source: '/wa/ar', destination: '/ar?utm_source=whatsapp' },
  { source: '/wa/atelier', destination: '/atelier?utm_source=whatsapp' },
  { source: '/wa/credits', destination: '/credits?utm_source=whatsapp' },
];

/**
 * The Gulf ads (campaigns named « …golfe… ») were published with links to
 * /ar, Morocco's page, and a Facebook post's link cannot be edited: their
 * visitors are sent to the standard Arabic page instead (owner, 2026-12-14).
 * The query string, campaign tags included, goes along.
 */
const GULF_CAMPAIGN_REDIRECT = {
  source: '/ar',
  has: [{ type: 'query', key: 'utm_campaign', value: '.*golfe.*' }],
  destination: '/ar-sa',
  permanent: false,
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Written into the pages and into /api/version by the same build, so a page
  // left open can tell a new version is out (src/lib/app-update.ts). Never a
  // date: this file is read several times per build, the two would differ.
  env: { NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_GIT_COMMIT_SHA ?? '' },
  async redirects() {
    return [...WHATSAPP_SHORT_LINKS.map((link) => ({ ...link, permanent: false })), GULF_CAMPAIGN_REDIRECT];
  },
};

export default nextConfig;
