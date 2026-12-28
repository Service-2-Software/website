/* Browsers that opened the team link are never tracked or identified. Runs offline. */
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const ORIGIN = 'https://s2s.test';
const TRACKERS = /googletagmanager\.com|b2bjsstore|apollo\.io/;

async function visit(context, cookie) {
  if (cookie) await context.addCookies([{ name: 's2s_team', value: cookie, url: ORIGIN }]);
  const page = await context.newPage();
  const trackers = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (TRACKERS.test(url)) trackers.push(new URL(url).hostname);
    return url.startsWith(ORIGIN) && !url.includes('/assets/') ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML }) : route.abort();
  });
  await page.goto(ORIGIN);
  await page.evaluate(() => setCookieConsent('granted'));
  await page.evaluate(() => sp('companies'));
  await page.reload();
  await page.waitForTimeout(300);
  const events = await page.evaluate(() => (window.dataLayer || []).map((a) => [...a]).filter((a) => a[0] === 'event').length);
  return { trackers: new Set(trackers).size, events };
}

test('an ordinary visitor who accepts cookies is counted', async ({ context }) => {
  const seen = await visit(context);
  expect(seen.trackers).toBe(3);
  expect(seen.events).toBeGreaterThan(0);
});

test('a team browser loads no trackers and sends no events, even after accepting cookies', async ({ context }) => {
  expect(await visit(context, '1')).toEqual({ trackers: 0, events: 0 });
});
