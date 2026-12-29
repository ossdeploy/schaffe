import vm from 'node:vm';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readScormPackage, resultFromCmi } from '../../src/lib/scorm.js';
import { playerPage, playerScript, type PlayerConfig } from '../../src/lib/scorm-player.js';
import { launchToken, verifyLaunchToken } from '../../src/lib/trainings.js';
import { scormZip } from '../helpers/scorm.js';

describe('SCORM packages', () => {
  it('reads version, start page and mastery score of both standards', () => {
    expect(readScormPackage(scormZip({ mastery: 80 }))).toMatchObject({ version: '1.2', launchPath: 'course/index.html?x=1', masteryScore: 80 });
    expect(readScormPackage(scormZip({ version: '2004', mastery: 70 }))).toMatchObject({ version: '2004', masteryScore: 70 });
    const { files, masteryScore } = readScormPackage(scormZip());
    expect(masteryScore).toBeNull();
    expect(files.find((f) => f.path === 'course/clip.mp4')).toMatchObject({ contentType: 'video/mp4', content: Buffer.from('0123456789') });
  });

  it('says what is wrong with other files', () => {
    expect(() => readScormPackage(Buffer.from('no zip'))).toThrow('not a readable zip');
    expect(() => readScormPackage(Buffer.from(zipSync({ 'a.html': strToU8('x') })))).toThrow('no imsmanifest.xml');
    expect(() => readScormPackage(scormZip({ scos: 2 }))).toThrow('2 separate lessons');
    expect(() => readScormPackage(scormZip({ href: 'missing.html' }))).toThrow('not in the zip');
    expect(() => readScormPackage(scormZip({ href: 'https://evil.example/x.html' }))).toThrow('not in the zip');
    expect(() => readScormPackage(scormZip({}, { 'course/index.html': '', '../../etc/x': '' }))).toThrow('outside');
    expect(() => readScormPackage(scormZip({}, Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`f${i}`, '']))))).toThrow('too large');
  });
});

describe('result of a course', () => {
  it.each([
    ['1.2', { 'cmi.core.lesson_status': 'incomplete', 'cmi.core.score.raw': '90' }, 80, 'in_progress', 90],
    ['1.2', { 'cmi.core.lesson_status': 'completed' }, 80, 'passed', null],
    ['1.2', { 'cmi.core.lesson_status': 'completed', 'cmi.core.score.raw': '60' }, 80, 'failed', 60],
    ['1.2', { 'cmi.core.lesson_status': 'passed', 'cmi.core.score.raw': '8', 'cmi.core.score.max': '10' }, 80, 'passed', 80],
    ['1.2', { 'cmi.core.lesson_status': 'failed', 'cmi.core.score.raw': '' }, null, 'failed', null],
    ['2004', { 'cmi.completion_status': 'completed', 'cmi.success_status': 'failed', 'cmi.score.scaled': '0.57' }, null, 'failed', 57],
    ['2004', { 'cmi.completion_status': 'incomplete', 'cmi.success_status': 'unknown' }, null, 'in_progress', null],
    ['2004', { 'cmi.success_status': 'passed', 'cmi.score.scaled': '1' }, 70, 'passed', 100],
    ['2004', { 'cmi.completion_status': 'completed' }, null, 'passed', null],
  ] as const)('%s %o, mastery %s → %s %s', (version, cmi, mastery, status, score) => {
    expect(resultFromCmi(cmi, version, mastery)).toEqual({ status, score });
  });
});

describe('SCORM runtime', () => {
  type Api = Record<string, (...args: string[]) => string>;
  function run(config: Partial<PlayerConfig>, ok = true) {
    const sent: { seq: number; cmi: Record<string, string> }[] = [];
    const listeners: Record<string, () => void> = {};
    const timers: (() => void)[] = [];
    const push = (body: string) => sent.push(JSON.parse(body));
    const warning = { hidden: true };
    const window: { API?: Api; API_1484_11?: Api } = {};
    vm.runInNewContext(playerScript({ version: '1.2', title: 'T', fixed: {}, saved: {}, launchUrl: '', appOrigin: 'http://app', ...config }), {
      window, parent: { postMessage: () => {} }, document: { getElementById: () => warning },
      setInterval: (f: () => void) => timers.push(f), addEventListener: (name: string, f: () => void) => (listeners[name] = f),
      fetch: async (_url: string, init: { body: string }) => { push(init.body); return { ok }; },
      navigator: { sendBeacon: (_url: string, [body]: string[]) => push(body!) }, Blob: function (parts: string[]) { return parts; },
    });
    return { api: (window.API ?? window.API_1484_11)!, window, sent, warning, tick: () => timers.forEach((f) => f()), close: () => listeners.pagehide!() };
  }
  const settled = () => new Promise((r) => setTimeout(r, 5));

  it('1.2: reads, writes, counts and saves', async () => {
    const { api, window, sent } = run({ fixed: { 'cmi.core.student_name': 'Schulz, Mia' }, saved: { 'cmi.suspend_data': 'page 3' } });
    expect(window.API_1484_11).toBeUndefined();
    expect(api.LMSGetValue!('cmi.suspend_data')).toBe('');
    expect(api.LMSGetLastError!()).toBe('301');
    expect(api.LMSInitialize!('')).toBe('true');
    expect(api.LMSGetValue!('cmi.suspend_data')).toBe('page 3');
    expect(api.LMSGetValue!('cmi.core.student_name')).toBe('Schulz, Mia');
    expect(api.LMSGetValue!('cmi.core.lesson_status')).toBe('not attempted');
    expect(api.LMSSetValue!('cmi.core.student_name', 'x')).toBe('false');
    expect(api.LMSGetLastError!()).toBe('403');
    expect(api.LMSGetValue!('cmi.interactions._count')).toBe('0');
    api.LMSSetValue!('cmi.interactions.0.id', 'q1');
    api.LMSSetValue!('cmi.interactions.1.id', 'q2');
    expect(api.LMSGetValue!('cmi.interactions._count')).toBe('2');
    api.LMSSetValue!('cmi.core.lesson_status', 'passed');
    expect(api.LMSCommit!('')).toBe('true');
    await settled();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.cmi).toEqual({ 'cmi.suspend_data': 'page 3', 'cmi.interactions.0.id': 'q1', 'cmi.interactions.1.id': 'q2', 'cmi.core.lesson_status': 'passed' });
  });

  it('saves again after a failure and when the window closes', async () => {
    const { api, sent, warning, tick, close } = run({}, false);
    api.LMSInitialize!('');
    api.LMSSetValue!('cmi.core.lesson_location', '1');
    api.LMSCommit!('');
    await settled();
    expect(warning.hidden).toBe(false);
    tick();
    await settled();
    expect(sent).toHaveLength(2);
    api.LMSSetValue!('cmi.core.lesson_location', '2');
    close();
    expect(sent.at(-1)!.cmi['cmi.core.lesson_location']).toBe('2');
  });

  it('2004: a course that ends without a status is completed', async () => {
    const { api, sent } = run({ version: '2004' });
    expect(api.Initialize!('')).toBe('true');
    expect(api.GetValue!('cmi.location')).toBe('');
    expect(api.GetLastError!()).toBe('403');
    expect(api.Terminate!('')).toBe('true');
    await settled();
    expect(sent[0]!.cmi).toEqual({ 'cmi.completion_status': 'completed' });
  });

  it('puts stored values into the page without letting them break out', () => {
    const page = playerPage({ version: '1.2', title: '</title><b>', fixed: {}, saved: { 'cmi.suspend_data': '</script><script>alert(1)' }, launchUrl: 'files/a"b', appOrigin: '' });
    expect(page).not.toContain('</script><script>alert');
    expect(page).not.toContain('</title><b>');
    expect(page).not.toContain('files/a"b');
  });
});

describe('launch token', () => {
  const id = '6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10';
  it('is valid for this attempt and 12 hours', () => {
    const token = launchToken('secret', id, 0);
    expect(token.length).toBeLessThanOrEqual(100); // Fastify's limit for a path parameter
    expect(verifyLaunchToken('secret', token, 11 * 3600_000)).toBe(id);
    expect(verifyLaunchToken('secret', token, 13 * 3600_000)).toBeNull();
    expect(verifyLaunchToken('other', token, 0)).toBeNull();
    expect(verifyLaunchToken('secret', token.replace('6f1c', '7f1c'), 0)).toBeNull();
    expect(verifyLaunchToken('secret', 'x', 0)).toBeNull();
  });
});
