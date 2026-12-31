// Takes the pictures in docs/screenshots/ (site/assets is a link to it) and copies them into the package for OSS Deploy, which cannot upload links. Start it with `pnpm screenshots`, which brings up the demo company on a fixed day.
// A new page: add a line to SHOTS and use the picture in docs/features/. The script saves nothing in the app, except the request for `connect` and the log entry for `view-as`.
/* global document */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE_URL;
const DAY = process.env.SCREENSHOT_DAY;
if (!BASE || !DAY) throw new Error('Start this with `pnpm screenshots`.');
const OUT = fileURLToPath(new URL('../../../docs/screenshots/', import.meta.url));
const PACKAGE = fileURLToPath(new URL('../../../deploy/ossdeploy/screenshots/', import.meta.url));
const ONLY = process.env.ONLY?.split(',');
const HR = 'hr.admin';
const MANAGER = 'manager';
const EMPLOYEE = 'employee';

const get = (page, query) => page.evaluate(async (q) => (await fetch(`/api/rest/${q}`, { headers: { 'X-Requested-With': 'schaffe' } })).json(), query);
const idOf = async (page, query) => {
  const [row] = await get(page, `${query}&select=id&limit=1`);
  if (!row) throw new Error(`nothing found for ${query}`);
  return row.id;
};

/**
 * Name of the file, who is signed in, address (or a function that finds it), and options: dark, mobile, full (whole page), locale, before(page).
 * Names: page, what is special about it, language or device, theme: `people`, `goals-team`, `people-german`, `people-german-dark`.
 * `dark: true` takes the page a second time in the dark theme, as `<name>-dark`. Every picture on the project page (site/index.html) needs it.
 */
const SHOTS = [
  ['login', null, '/login'],
  ['people', HR, '/people', { dark: true }],
  ['people-german', HR, '/people', { locale: 'de-DE', dark: true }],
  ['people-mobile', HR, '/people', { mobile: true }],
  ['person', HR, async (p) => `/people/${await idOf(p, 'people?email=eq.manager@blackforest-sensors.example')}`, { full: true, dark: true }],
  ['view-as', HR, async (p) => `/people/${await idOf(p, 'people?email=eq.employee@blackforest-sensors.example')}`, { before: async (p) => {
    await p.getByRole('button', { name: 'View as' }).click();
    await p.getByRole('button', { name: 'View', exact: true }).click();
    await p.getByRole('button', { name: 'Stop' }).waitFor();
  } }],
  ['person-timeline', HR, async (p) => `/people/${await idOf(p, 'people?email=eq.manager@blackforest-sensors.example')}?tab=timeline`],
  ['search', HR, '/people', { before: async (p) => { await p.keyboard.press('Control+k'); await p.keyboard.type('sensor'); } }],
  ['org-units-graph', HR, '/org-units', { full: true, dark: true }],
  ['org-units-list', HR, '/org-units?tab=list'],
  ['org-unit', HR, async (p) => `/org-units/${await idOf(p, 'org_units?code=eq.ENG')}`, { full: true }],
  ['locations', HR, '/locations'],
  ['locations-edit', HR, '/locations', { before: async (p) => p.getByRole('button', { name: 'Edit Freiburg' }).click() }],
  ['job-titles', HR, '/job-titles'],
  ['positions', HR, '/positions', { dark: true }],
  ['position', HR, async (p) => `/positions/${await idOf(p, 'positions?status=eq.open&external=is.true&order=title')}`, { full: true }],
  ['position-closed', HR, async (p) => `/positions/${await idOf(p, 'positions?status=eq.filled&ads=neq.[]&order=title')}`],
  ['careers', null, '/careers'],
  ['career-job', HR, async (p) => `/careers/${await idOf(p, 'positions?status=eq.open&external=is.true&order=title')}`],
  ['deadlines', MANAGER, '/deadlines', { full: true, dark: true, before: async (p) => p.getByRole('button', { name: /^Growth talk 2026 Talk/ }).first().click() }],
  ['deadlines-new', HR, '/deadlines', { before: async (p) => p.getByRole('button', { name: 'New deadline' }).click() }],
  ['deadlines-edit', HR, '/deadlines', { before: async (p) => p.getByRole('button', { name: 'Edit deadlines' }).click() }],
  ['access-tokens', EMPLOYEE, '/access-tokens'],
  ['connect', EMPLOYEE, (p) => p.evaluate(async () => {
    const res = await fetch('/api/oauth/device', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'schaffe' }, body: '{"client_name":"Schaffe CLI on laptop"}' });
    return `/connect?code=${(await res.json()).user_code}`;
  })],
  ['growth-talks-my', EMPLOYEE, '/growth-talks'],
  ['growth-talks-team', MANAGER, '/growth-talks?tab=team'],
  ['growth-talks-org', HR, '/growth-talks?tab=org', { full: true }],
  ['growth-talk', MANAGER, async (p) => `/growth-talks/${await idOf(p, 'growth_talks?status=eq.scheduled&my_relation=eq.host&order=scheduled_at')}`, { full: true, dark: true }],
  ['okrs', EMPLOYEE, '/okrs', { dark: true }],
  ['okr', HR, async (p) => `/okrs/${await idOf(p, 'okrs?order=title')}`, { full: true }],
  ['goals', EMPLOYEE, '/goals'],
  ['goals-team', MANAGER, '/goals?scope=team', { dark: true }],
  ['goals-meeting', MANAGER, async (p) => `/goals?meeting=${await idOf(p, 'people?email=eq.employee@blackforest-sensors.example')}`],
  ['trainings', EMPLOYEE, '/trainings'],
  ['trainings-courses', HR, '/trainings?tab=courses'],
  ['trainings-team', MANAGER, '/trainings?tab=compliance', { full: true, dark: true }],
  ['settings-retention', HR, '/admin/settings?tab=retention'],
  ['settings', HR, '/admin/settings'],
  ['changes', HR, '/admin/changes'],
  ['point-in-time', HR, '/admin/point-in-time?at=2026-06-15T12:00:00Z'],
];

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const errors = [];

async function take([name, user, target, { dark, mobile, full, before, locale = 'en-GB' } = {}]) {
  const ctx = await browser.newContext({
    baseURL: BASE,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: 'reduce',
    locale,
    timezoneId: 'Europe/Berlin',
  });
  try {
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date(`${DAY}T10:00:00+01:00`) });
    await page.addInitScript((theme) => localStorage.setItem('schaffe.theme', theme), dark ? 'dark' : 'light');
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('response', (r) => r.status() >= 400 && user && errors.push(`${name}: ${r.status()} ${r.url()}`));
    if (user) {
      const res = await ctx.request.post('/api/auth/mock-login', {
        data: { email: `${user}@blackforest-sensors.example` },
        headers: { 'X-Requested-With': 'schaffe' },
      });
      if (!res.ok()) throw new Error(`sign-in failed: ${res.status()}`);
      if (typeof target === 'function') await page.goto('/logo.svg');
    }
    await page.goto(typeof target === 'function' ? await target(page) : target);
    const settle = async () => {
      await page.waitForLoadState('networkidle');
      await page.waitForFunction(() => !document.querySelector('.ant-skeleton, .ant-spin-spinning'));
      await page.waitForTimeout(1200); // charts draw themselves in
    };
    await settle();
    if (before) {
      await before(page);
      await settle();
    }
    await page.addStyleTag({ content: '.k-version { visibility: hidden }' }); // it would change every picture with every commit
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full, animations: 'disabled', caret: 'hide' });
    console.log('saved', name);
  } catch (e) {
    errors.push(`${name}: ${e.message}`);
  } finally {
    await ctx.close();
  }
}

const queue = SHOTS.flatMap(([name, user, target, options]) => [
  [name, user, target, { ...options, dark: false }],
  ...(options?.dark ? [[`${name}-dark`, user, target, options]] : []),
]).filter(([name]) => !ONLY || ONLY.includes(name.replace(/-dark$/, '')));
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await take(queue.shift()); }));
await browser.close();
fs.rmSync(PACKAGE, { recursive: true, force: true });
fs.cpSync(OUT, PACKAGE, { recursive: true });
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
