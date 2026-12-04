import { test, expect } from '@playwright/test';

test.describe('Landing Page (/)', () => {
  test('loads and displays hero title', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1').first()).toContainText('Une photo de la fiche');
  });

  test('has "Essayer gratuitement" CTA buttons linking to /atelier', async ({ page }) => {
    await page.goto('/');
    const ctas = page.getByRole('link', { name: /essayer/i });
    const count = await ctas.count();
    expect(count).toBeGreaterThanOrEqual(1);
    await expect(ctas.first()).toHaveAttribute('href', '/atelier');
  });

  test('has "Connexion" link in navbar', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: /connexion/i }).first()).toBeVisible();
  });

  test('the hero shows the real sheet and its cutting plan', async ({ page }) => {
    await page.goto('/');
    const demo = page.getByTestId('hero-demo');
    await expect(demo).toBeVisible();
    await expect(demo.locator('img[src="/landing/fiche-887.png"]')).toHaveCount(1);
    await expect(demo.locator('img[src="/landing/plan-887.webp"]')).toHaveCount(1);
  });

  test('how it works lists 4 steps', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('steps-list').locator('> li')).toHaveCount(4);
  });

  test('pricing shows the 4 credit packs', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('pricing-packs').locator('> article')).toHaveCount(4);
  });

  test('the tutorial is the French one, loaded from the start only once clicked', async ({ page }) => {
    await page.goto('/');
    const video = page.getByTestId('tutorial-video');
    await expect(video.locator('iframe')).toHaveCount(0);
    await video.getByRole('button').click();
    const src = await video.locator('iframe').getAttribute('src');
    expect(src).toContain('/embed/rpPj1KqF14I');
    expect(src).toContain('start=0');
  });

  test('dark mode toggle is present', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('button[aria-label*="Mode" i]').first()).toBeVisible();
  });

  test('the locale switcher offers exactly the locales the app still serves', async ({ page }) => {
    await page.goto('/');
    // A combobox offering exactly SELECTABLE_LOCALES, each option with its flag.
    const picker = page.getByTestId('locale-switcher').first();
    await expect(picker).toBeVisible();
    await picker.click();
    const options = page.getByRole('listbox').getByRole('option');
    await expect(options).toHaveCount(3);
    await expect(options.locator('svg').first()).toBeVisible();
    await expect(options.filter({ has: page.locator('svg') })).toHaveCount(3);
    await expect(page.locator('[role="option"][data-locale="en"]')).toHaveCount(1);
    await expect(page.locator('[role="option"][data-locale="ar"]')).toHaveCount(1);
  });
});