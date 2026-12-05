#!/usr/bin/env node
/**
 * Tells Bing (and the other IndexNow engines) that qatlia.ma's public pages
 * changed, so they recrawl them without waiting. ChatGPT searches with Bing.
 *
 * Run it by hand once a deployment that changes public pages is live:
 *   npm run indexnow
 *
 * It reads the URLs from the live sitemap, adds /llms.txt, and posts them to
 * api.indexnow.org. The key is public by design: IndexNow checks that
 * https://qatlia.ma/<key>.txt holds it (public/<key>.txt).
 */

const HOST = 'qatlia.ma';
const KEY = '02706c192313777e32d04b5a5bd15c86';

const sitemap = await fetch(`https://${HOST}/sitemap.xml`);
if (!sitemap.ok) throw new Error(`sitemap.xml: HTTP ${sitemap.status}`);
const urls = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
urls.push(`https://${HOST}/llms.txt`);

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls }),
});

// 200 = accepted, 202 = accepted while the key is being checked.
console.log(`IndexNow: HTTP ${response.status} for ${urls.length} URLs`);
for (const url of urls) console.log(`  ${url}`);
if (!response.ok) {
  console.error(await response.text());
  process.exit(1);
}
