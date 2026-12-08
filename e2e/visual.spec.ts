/**
 * The look of the web app, screen by screen, in both themes, at desktop and phone widths. Data comes from the offline
 * mock and the clock is frozen at 9 November 2026 10:00 (Cape Town), so every run draws the same pixels.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const WEB = 'http://localhost:3100';
const NOW = new Date('2026-11-09T08:00:00Z');
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const;
const VISITOR = ['/', '/experiences', '/sign-in', '/apply?for=private', '/boutique'];
/** Pages checked for width only (no screenshot): their row of filters holds locked chips. */
const WIDTH_ONLY = ['/lifestyle', '/members', '/tv', '/search', '/join'];
const MEMBER = ['/', '/experiences', '/bookings', '/profile', '/concierge'];

async function prepare(page: Page, theme: 'dark' | 'light') {
  await page.clock.install({ time: NOW });
  await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  await page.addInitScript((t) => { try { window.localStorage.setItem('quintara.theme', t); } catch { /* ignore */ } }, theme);
}
/** Moves the frozen clock on in small steps (the mock answers after a short timer) until `done` holds. */
async function advanceUntil(page: Page, done: () => Promise<boolean>) {
  for (let i = 0; i < 40 && !(await done()); i++) await page.clock.runFor(300);
}
async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  // Loading shows grey skeleton bars; wait until every one has given way to content.
  await advanceUntil(page, async () => (await page.locator('.skeleton').count()) === 0);
  await expect(page.locator('.skeleton')).toHaveCount(0);
  // Then a little longer, for what loads without a skeleton (the header's unread dots).
  await page.clock.runFor(1000);
  await page.evaluate(() => document.fonts.ready);
  // Full-page screenshots include photographs below the fold: load them all now and wait until each is drawn,
  // so a lazy image is never caught half-loaded.
  await page.evaluate(async () => {
    const images = [...document.images];
    for (const img of images) img.loading = 'eager';
    await Promise.all(images.map((img) => (img.complete ? img.decode().catch(() => undefined) : new Promise((resolve) => { img.onload = img.onerror = resolve; }).then(() => img.decode().catch(() => undefined)))));
  });
}
const slug = (path: string) => (path === '/' ? 'home' : path.slice(1).replace(/\//g, '-'));

for (const theme of ['dark', 'light'] as const) {
  for (const [size, viewport] of Object.entries(VIEWPORTS)) {
    test(`visitor screens, ${theme}, ${size}`, async ({ browser }) => {
      const page = await browser.newPage({ viewport });
      await prepare(page, theme);
      for (const path of VISITOR) {
        await page.goto(WEB + path);
        await settle(page);
        // Nothing may be wider than the screen (no sideways scrolling on a phone).
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        await expect(page).toHaveScreenshot(`visitor-${slug(path)}-${theme}-${size}.png`, { fullPage: true });
      }
      for (const path of WIDTH_ONLY) {
        await page.goto(WEB + path);
        await settle(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(viewport.width);
      }
      await page.close();
    });

    test(`member screens, ${theme}, ${size}`, async ({ browser }) => {
      const page = await browser.newPage({ viewport });
      await prepare(page, theme);
      await page.goto(`${WEB}/sign-in`);
      await page.locator('input[type=email]').fill('thandi@example.com');
      await page.getByRole('button', { name: 'Sign in' }).click();
      await advanceUntil(page, async () => !new URL(page.url()).pathname.startsWith('/sign-in'));
      await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'));
      for (const path of MEMBER) {
        await page.goto(WEB + path);
        await settle(page);
        await expect(page).toHaveScreenshot(`member-${slug(path)}-${theme}-${size}.png`, { fullPage: true });
      }
      await page.close();
    });
  }
}
