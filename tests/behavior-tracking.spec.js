/* GA4 behavior events: only after consent, never with form contents. Runs offline. */
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

async function open(page, url, consent) {
  await page.addInitScript((c) => {
    if (c) localStorage.setItem('s2s_cookie_consent', c);
    window.fetch = () => Promise.resolve(new Response(''));
    window.open = () => null;
  }, consent);
  await page.route('**/*', (r) => (r.request().resourceType() === 'document' ? r.fulfill({ contentType: 'text/html', body: HTML }) : r.abort()));
  await page.goto('https://s2s.test' + url, { waitUntil: 'load' });
}
const events = (page) =>
  page.evaluate(() => (window.dataLayer || []).map((a) => [...a]).filter((a) => a[0] === 'event').map((a) => ({ name: a[1], ...a[2] })));
const names = async (page) => (await events(page)).map((e) => e.name);

test('sends nothing until analytics cookies are accepted', async ({ page }) => {
  await open(page, '/', null);
  await page.evaluate(() => document.querySelector('#nav button, #nav a').click());
  expect(await names(page)).toEqual([]);
  await page.evaluate(() => setCookieConsent('granted'));
  await expect.poll(() => names(page)).toContain('page_view');
  await expect.poll(() => names(page)).toContain('page_load_time');
});

test('declining keeps every event off', async ({ page }) => {
  await open(page, '/military', 'denied');
  await page.evaluate(() => { lead('x'); track('cta_click', {}); });
  expect(await names(page)).toEqual([]);
});

test('company form counts as a lead once the partner check is confirmed', async ({ page }) => {
  await open(page, '/companies', 'granted');
  await page.evaluate(() => {
    const f = document.querySelector('#page-companies form.lead');
    f.querySelector('[name=email]').value = 'secret@person.test';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    f.querySelector('[name=email]').dispatchEvent(new Event('input', { bubbles: true }));
    leadSubmit(f, 'co');
  });
  expect(await names(page)).not.toContain('generate_lead');
  await page.check('#pg-check');
  await page.click('#pg-yes');
  const sent = await events(page);
  expect(sent.filter((e) => e.name === 'generate_lead').map((e) => e.form_name)).toEqual(['companies-company']);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await names(page)).not.toContain('form_abandon');
  expect(JSON.stringify(await events(page))).not.toContain('secret@person.test');
});

test('a started, unsent form counts as abandoned', async ({ page }) => {
  await open(page, '/military', 'granted');
  await page.evaluate(() => {
    document.querySelector('#ac-mil form input:not([type=hidden])').dispatchEvent(new Event('input', { bubbles: true }));
    window.dispatchEvent(new Event('pagehide'));
  });
  expect((await events(page)).filter((e) => e.name === 'form_abandon').map((e) => e.form_name)).toEqual(['military-military']);
});

test('bookings, repeat clicks, own errors and the application thank-you are counted', async ({ page }) => {
  await open(page, '/sb-application', 'granted');
  await page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.test', data: { event: 'calendly.event_scheduled' } }));
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://calendly.com', data: { event: 'calendly.event_scheduled' } }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', filename: location.origin + '/' }));
    const b = document.createElement('button'); b.textContent = 'Go'; document.body.appendChild(b);
    for (let i = 0; i < 4; i++) b.click();
    const y = document.createElement('div'); y.className = '_form-thank-you'; y.textContent = 'Thanks'; document.getElementById('page-sbapp').appendChild(y);
  });
  await expect.poll(async () => (await events(page)).filter((e) => e.name === 'generate_lead').map((e) => e.form_name)).toEqual(['sb-application']);
  const n = await names(page);
  for (const [name, count] of [['calendly_booked', 1], ['exception', 1], ['rage_click', 1], ['button_click', 4]]) {
    expect(n.filter((x) => x === name).length, name).toBe(count);
  }
});
