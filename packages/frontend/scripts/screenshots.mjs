// Takes the README/docs screenshots with Playwright against a running `pnpm mock`.
//   pnpm --filter @schaffe/frontend screenshots            (BASE_URL defaults to http://localhost:6755)
// Env: BASE_URL, OUT_DIR (default ../../docs/screenshots), LOGIN_EMAIL (default hr.admin@blackforest-sensors.example), ONLY (comma list)
// Growth talk shots sign in as their own demo user (EMPLOYEE_EMAIL / MANAGER_EMAIL / HR_EMAIL; LOGIN_EMAIL is used for the rest).
// Read-only: the script never writes data.
import { chromium } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL ?? 'http://localhost:6755';
const OUT = path.resolve(here, process.env.OUT_DIR ?? '../../../docs/screenshots');
const EMAIL = process.env.LOGIN_EMAIL ?? 'hr.admin@blackforest-sensors.example';
const ONLY = process.env.ONLY?.split(',');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
await ctx.addInitScript(() => {
  try {
    if (!sessionStorage.getItem('k-shot-init')) {
      localStorage.setItem('schaffe.theme', 'light');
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
await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'schaffe' } }).catch(() => {}));
await ctx.clearCookies();
await page.goto(`${BASE}/login`);
await settle();
if (want('login')) await shot('login');

// sign in (mock) — works for the real backend; in SCHAFFE_DEV_DIRECT mode the session is stubbed
let signedInAs = null;
async function login(email) {
  if (signedInAs === email) return;
  if (signedInAs) {
    await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'schaffe' } }).catch(() => {}));
    await ctx.clearCookies();
  }
  await page.goto(`${BASE}/login`);
  await settle(600);
  const card = page.locator('.k-demo-user', { hasText: email });
  if (await card.count()) {
    await card.first().click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {});
  } else {
    await page.goto(`${BASE}/people`);
  }
  signedInAs = email;
  await settle(1200);
}
await login(EMAIL);

// 2. directory
if (want('people')) {
  await page.goto(`${BASE}/people`);
  await settle(1200);
  await shot('people');
}

// 3. profile — demo manager (has reports, dotted lines, history)
async function personIdByEmail(email) {
  return page.evaluate(async (e) => {
    const r = await fetch(`/api/rest/people?select=id&email=eq.${encodeURIComponent(e)}`, { headers: { 'X-Requested-With': 'schaffe' } });
    return (await r.json())[0]?.id;
  }, email);
}
async function unitIdByCode(code) {
  return page.evaluate(async (c) => {
    const r = await fetch(`/api/rest/org_units?select=id&code=eq.${encodeURIComponent(c)}`, { headers: { 'X-Requested-With': 'schaffe' } });
    return (await r.json())[0]?.id;
  }, code);
}
const personEmail = process.env.PERSON_EMAIL ?? 'manager@blackforest-sensors.example';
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
if (want('okrs') || want('okr')) {
  await login(process.env.EMPLOYEE_EMAIL ?? 'employee@blackforest-sensors.example');
  await page.goto(`${BASE}/okrs?owner=me`);
  await settle(1200);
  if (want('okrs')) await shot('okrs');
  if (want('okr')) {
    await page.locator('.ant-table-row a.k-link').filter({ hasText: 'mentoring' }).first().click();
    await settle(1500);
    await shot('okr', { fullPage: true });
  }
  await login(EMAIL);
}

if (want('positions')) {
  await page.goto(`${BASE}/positions`);
  await settle(1200);
  await shot('positions');
}
if (want('position')) {
  await page.goto(`${BASE}/positions?q=web`);
  await settle(1200);
  await page.locator('.ant-table-row a.k-link').first().click();
  await settle(1200);
  await shot('position', { fullPage: true });
}

if (want('point-in-time')) {
  await page.goto(`${BASE}/point-in-time?at=2026-01-15T12:00:00Z&q=web`);
  await settle(1200);
  await shot('point-in-time');
}

if (want('changes')) {
  await page.goto(`${BASE}/changes`);
  await settle(1200);
  await shot('changes');
}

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
  await page.evaluate(() => localStorage.setItem('schaffe.theme', 'dark'));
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
  await page.evaluate(() => localStorage.setItem('schaffe.theme', 'light'));
}

// 8. mobile
if (want('mobile')) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/people`);
  await settle(1200);
  await shot('people-mobile');
}

// 9. growth talks — each as its own demo user
await page.setViewportSize({ width: 1440, height: 900 });
const EMPLOYEE = process.env.EMPLOYEE_EMAIL ?? 'employee@blackforest-sensors.example';
const MANAGER = process.env.MANAGER_EMAIL ?? 'manager@blackforest-sensors.example';
const HR = process.env.HR_EMAIL ?? 'hr.admin@blackforest-sensors.example';
async function nextTalkOf(email) {
  return page.evaluate(async (e) => {
    const h = { headers: { 'X-Requested-With': 'schaffe' } };
    const p = await (await fetch(`/api/rest/people?select=id&email=eq.${encodeURIComponent(e)}`, h)).json();
    const t = await (
      await fetch(`/api/rest/growth_talks?select=id&person_id=eq.${p[0]?.id}&status=eq.scheduled&order=scheduled_at.asc&limit=1`, h)
    ).json();
    return t[0]?.id;
  }, email);
}
if (want('growth-talks-my') || want('growth-talk') || want('growth-talk-dark')) {
  await login(EMPLOYEE);
  if (want('growth-talks-my')) {
    await page.goto(`${BASE}/growth-talks`);
    await settle(1400);
    await shot('growth-talks-my', { fullPage: true });
  }
  const talkId = await nextTalkOf(EMPLOYEE);
  if (talkId && want('growth-talk')) {
    await page.goto(`${BASE}/growth-talks/${talkId}`);
    await settle(1500);
    await shot('growth-talk', { fullPage: true });
  }
  if (talkId && want('growth-talk-dark')) {
    await page.evaluate(() => localStorage.setItem('schaffe.theme', 'dark'));
    await page.goto(`${BASE}/growth-talks/${talkId}`);
    await settle(1500);
    await shot('growth-talk-dark');
    await page.evaluate(() => localStorage.setItem('schaffe.theme', 'light'));
  }
}
if (want('growth-talks-team')) {
  await login(MANAGER);
  await page.goto(`${BASE}/growth-talks?tab=team`);
  await settle(1400);
  await shot('growth-talks-team', { fullPage: true });
}
if (want('growth-talks-org')) {
  await login(HR);
  await page.goto(`${BASE}/growth-talks?tab=org`);
  await settle(1800);
  await shot('growth-talks-org', { fullPage: true });
}

await browser.close();
