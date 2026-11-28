// Takes the README/docs screenshots with Playwright against a running dev server.
//   pnpm --filter @kollege/frontend screenshots            (BASE_URL defaults to http://localhost:6744)
// Env: BASE_URL, OUT_DIR (default ../../docs/screenshots), LOGIN_EMAIL (default hr.admin@nordlicht.example), ONLY (comma list)
import { chromium } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL ?? 'http://localhost:6744';
const OUT = path.resolve(here, process.env.OUT_DIR ?? '../../../docs/screenshots');
const EMAIL = process.env.LOGIN_EMAIL ?? 'hr.admin@nordlicht.example';
const ONLY = process.env.ONLY?.split(',');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
await ctx.addInitScript(() => {
  try {
    if (!sessionStorage.getItem('k-shot-init')) {
      localStorage.setItem('kollege.theme', 'light');
      sessionStorage.setItem('k-shot-init', '1');
    }
  } catch {
    /* storage blocked */
  }
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('[console]', m.text()));

const want = (name) => !ONLY || ONLY.includes(name);
const settle = async (ms = 900) => {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(ms);
};
const shot = async (name, opts = {}) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), ...opts });
  console.log('saved', name);
};

// 1. login — sign out first (real backend: drops the cookie; dev-direct stub: flips its session)
await page.goto(`${BASE}/login`);
await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'kollege' } }).catch(() => {}));
await ctx.clearCookies();
await page.goto(`${BASE}/login`);
await settle();
if (want('login')) await shot('login');

// sign in (mock) — works for the real backend; in KOLLEGE_DEV_DIRECT mode the session is stubbed
const card = page.locator('.k-demo-user', { hasText: EMAIL });
if (await card.count()) {
  await card.first().click();
  await page.waitForURL(/\/people/, { timeout: 15000 }).catch(() => {});
} else {
  await page.goto(`${BASE}/people`);
}
await settle(1200);

// 2. directory
if (want('people')) {
  await page.goto(`${BASE}/people`);
  await settle(1200);
  await shot('people');
}

// 3. profile — demo manager (has reports, dotted lines, history)
async function personIdByEmail(email) {
  return page.evaluate(async (e) => {
    const r = await fetch(`/api/rest/people?select=id&email=eq.${encodeURIComponent(e)}`, { headers: { 'X-Requested-With': 'kollege' } });
    return (await r.json())[0]?.id;
  }, email);
}
async function unitIdByCode(code) {
  return page.evaluate(async (c) => {
    const r = await fetch(`/api/rest/org_units?select=id&code=eq.${encodeURIComponent(c)}`, { headers: { 'X-Requested-With': 'kollege' } });
    return (await r.json())[0]?.id;
  }, code);
}
const personEmail = process.env.PERSON_EMAIL ?? 'manager@nordlicht.example';
if (want('person')) {
  const id = await personIdByEmail(personEmail);
  await page.goto(`${BASE}/people/${id}`);
  await settle(1500);
  await shot('person', { fullPage: true });
}

// 4. org units graph + list
if (want('org-units-graph')) {
  await page.goto(`${BASE}/org-units`);
  await settle(1500);
  await shot('org-units-graph', { fullPage: true });
}
if (want('org-units-list')) {
  await page.goto(`${BASE}/org-units?tab=list`);
  await settle(1000);
  await shot('org-units-list');
}
if (want('org-units-tree')) {
  await page.goto(`${BASE}/org-units?tab=tree`);
  await settle(1000);
  await shot('org-units-tree');
}

// 5. org unit detail
if (want('org-unit')) {
  const id = await unitIdByCode(process.env.UNIT_CODE ?? 'ENG');
  await page.goto(`${BASE}/org-units/${id}`);
  await settle(1500);
  await shot('org-unit', { fullPage: true });
}

// 6. command palette
if (want('search')) {
  await page.goto(`${BASE}/people`);
  await settle(800);
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.k-palette-input');
  await page.keyboard.type('mia', { delay: 40 });
  await page.waitForTimeout(900);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  await shot('search');
  await page.keyboard.press('Escape');
}

// 7. dark mode
if (want('dark')) {
  await page.evaluate(() => localStorage.setItem('kollege.theme', 'dark'));
  await page.goto(`${BASE}/people`);
  await settle(1200);
  await shot('people-dark');
  await page.goto(`${BASE}/org-units`);
  await settle(1500);
  await shot('org-units-graph-dark');
  const id = await personIdByEmail(personEmail);
  await page.goto(`${BASE}/people/${id}`);
  await settle(1500);
  await shot('person-dark');
  await page.evaluate(() => localStorage.setItem('kollege.theme', 'light'));
}

// 8. mobile
if (want('mobile')) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/people`);
  await settle(1200);
  await shot('people-mobile');
}

await browser.close();
