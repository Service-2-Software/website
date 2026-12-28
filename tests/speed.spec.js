/* Keeps the page fast: nothing from other companies loads up front, images and
   fonts exist, links are real, and booking still opens. Runs offline. */
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ORIGIN = 'https://s2s.test';
const TYPES = { '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
const WIDGET = 'https://assets.calendly.com/assets/external/widget.js';

async function open(page, urlPath = '/', { calendly = 'ok' } = {}) {
  const seen = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    seen.push(url.href);
    if (url.origin === ORIGIN) {
      const file = path.join(ROOT, url.pathname);
      if (path.extname(file) && fs.existsSync(file)) return route.fulfill({ contentType: TYPES[path.extname(file)], body: fs.readFileSync(file) });
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML });
    }
    if (url.href === WIDGET && calendly === 'ok') {
      return route.fulfill({ contentType: 'text/javascript', body: 'window.popups=[];window.Calendly={initPopupWidget:(o)=>popups.push(o.url)}' });
    }
    return route.abort();
  });
  await page.goto(ORIGIN + urlPath);
  return seen;
}

test('first view loads only this site, and no hidden hero image on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  await page.waitForLoadState('load');
  expect(seen.filter((u) => !u.startsWith(ORIGIN) && !u.startsWith('data:') && !u.includes('testimonial.to'))).toEqual([]);
  expect(seen.filter((u) => u.includes('1522071820081'))).toEqual([]);
});

test('every image and font in index.html exists and gets a version', async () => {
  const { stamp } = await import('../scripts/stamp-assets.mjs');
  const once = stamp(HTML);
  expect(once).toMatch(/oswald-latin-variable\.woff2\?v=[0-9a-f]{10}/);
  expect(once).not.toMatch(/\/assets\/[\w./-]+\.(webp|png|jpg|woff2)(?!\?v=)/);
  expect(stamp(once)).toBe(once);
});

test('Calendly loads on first interaction and booking opens its popup', async ({ page }) => {
  const seen = await open(page, '/about');
  expect(seen).not.toContain(WIDGET);
  await page.getByRole('button', { name: /Get Involved With S2S/ }).click();
  await expect.poll(() => page.evaluate(() => window.popups)).toEqual([expect.stringContaining('calendly.com/davidhester/30minutes')]);
});

test('with Calendly blocked, booking opens in a new tab on the click itself', async ({ page }) => {
  await open(page, '/about', { calendly: 'blocked' });
  await page.evaluate(() => { window.opens = []; window.open = (u) => { opens.push(u); }; });
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => calBlocked)).toBe(true);
  expect(await page.evaluate(() => { calPopup(CAL_URLS.co, null); return opens; })).toEqual([expect.stringContaining('calendly.com/davidhester/s2s-hiring')]);
});

test('links have real addresses, and a plain click switches pages without a reload', async ({ page }) => {
  await open(page);
  await page.evaluate(() => setCookieConsent('denied'));
  expect(await page.locator('a:not([href])').count()).toBe(0);
  await page.evaluate(() => { window.sameDocument = true; });
  await page.locator('footer a', { hasText: 'For Companies' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/companies`);
  await expect(page.locator('#page-companies')).toHaveClass(/ac/);
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content', /military talent/);
  await page.goBack();
  await expect(page.locator('#page-home')).toHaveClass(/ac/);
  expect(await page.evaluate(() => window.sameDocument)).toBe(true);
  await page.locator('footer a', { hasText: 'Cookie Settings' }).click();
  await expect(page.locator('#cookie-banner')).toHaveClass(/show/);
});

test('no page runs off the side of a phone', async ({ page }) => {
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    for (const url of ['/', '/military', '/companies', '/about', '/resources', '/privacy']) {
      await open(page, url);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${url} at ${width}px`).toBeLessThanOrEqual(width);
    }
  }
});
