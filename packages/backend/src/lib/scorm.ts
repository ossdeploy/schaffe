/** SCORM packages (1.2 and 2004): reads the zip a course tool exports, and what a course reported. */
import path from 'node:path';
import type { TrainingAttemptStatus } from '@schaffe/shared';
import { XMLParser } from 'fast-xml-parser';
import { unzipSync } from 'fflate';

const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;
const MAX_FILES = 5000;

export type ScormVersion = '1.2' | '2004';
export interface ScormPackage {
  version: ScormVersion;
  /** start page, relative to the package, with its query string */
  launchPath: string;
  launchData: string;
  /** percent needed to pass, if the package says so */
  masteryScore: number | null;
  files: { path: string; contentType: string; content: Buffer }[];
}

/** The message is shown to the person who uploads. */
export class ScormError extends Error {}

const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json', xml: 'text/xml', txt: 'text/plain; charset=utf-8', vtt: 'text/vtt; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf', wasm: 'application/wasm',
};
const contentType = (file: string) => CONTENT_TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';

type Node = Record<string, unknown>;
const asList = (v: unknown): Node[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).filter((x): x is Node => typeof x === 'object');
const node = (v: unknown): Node => asList(v)[0] ?? {};
const text = (v: unknown): string => String((v !== null && typeof v === 'object' ? (v as Node)['#text'] : v) ?? '').trim();
const number = (v: unknown): number | null => (text(v) !== '' && Number.isFinite(Number(text(v))) ? Number(text(v)) : null);

export function readScormPackage(zip: Buffer): ScormPackage {
  let count = 0;
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip, {
      filter: (f) => {
        if (f.name.endsWith('/')) return false;
        total += f.originalSize; // fflate never unpacks more than this size
        if (++count > MAX_FILES || total > MAX_UNPACKED_BYTES) throw new ScormError(`the course is too large (at most ${MAX_FILES} files and ${MAX_UNPACKED_BYTES / 1024 / 1024} MB unpacked)`);
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ScormError) throw err;
    throw new ScormError('not a readable zip file');
  }
  const files = new Map<string, ScormPackage['files'][number]>();
  for (const [name, data] of Object.entries(entries)) {
    const file = path.posix.normalize(name.replaceAll('\\', '/')).replace(/^\/+/, '');
    if (file === '..' || file.startsWith('../')) throw new ScormError('the zip contains files outside its folder');
    files.set(file, { path: file, contentType: contentType(file), content: Buffer.from(data.buffer, data.byteOffset, data.byteLength) });
  }

  const xml = files.get('imsmanifest.xml')?.content;
  if (!xml) throw new ScormError('no imsmanifest.xml at the top of the zip: export the course as SCORM 1.2 or SCORM 2004');
  let manifest: Node;
  try {
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false });
    manifest = node((parser.parse(xml.toString('utf8')) as Node).manifest);
  } catch {
    throw new ScormError('imsmanifest.xml is not valid XML');
  }

  const organizations = node(manifest.organizations);
  const all = asList(organizations.organization);
  const organization = all.find((o) => o['@identifier'] === organizations['@default']) ?? all[0];
  const items: Node[] = [];
  const collect = (parent: Node | undefined) => {
    for (const item of asList(parent?.item)) {
      if (item['@identifierref']) items.push(item);
      collect(item);
    }
  };
  collect(organization);
  const resources = asList(node(manifest.resources).resource);
  const scos = items.flatMap((item) => {
    const resource = resources.find((r) => r['@identifier'] === item['@identifierref']);
    return resource && text(resource['@href']) ? [{ item, resource }] : [];
  });
  if (scos.length === 0) throw new ScormError('imsmanifest.xml names no start page');
  // shortcut: one lesson per package, which is what the usual course tools export; several need a menu and results per lesson.
  if (scos.length > 1) throw new ScormError(`the package has ${scos.length} separate lessons (SCOs), only packages with one are supported: export it as a single SCO`);
  const { item, resource } = scos[0]!;

  const base = [manifest['@base'], node(manifest.resources)['@base'], resource['@base']].map(text).join('');
  const target = new URL(`${base}${text(resource['@href'])}${text(item['@parameters'])}`, 'http://package/');
  const launchFile = decodeURIComponent(target.pathname.slice(1));
  if (target.host !== 'package' || !files.has(launchFile)) throw new ScormError(`the start page ${text(resource['@href'])} is not in the zip`);

  const schema = text(node(manifest.metadata).schemaversion);
  const objective = node(node(node(item.sequencing).objectives).primaryObjective);
  const measure = objective['@satisfiedByMeasure'] === 'true' ? (number(objective.minNormalizedMeasure) ?? 1) : null;
  const mastery = number(item.masteryscore) ?? (measure === null ? null : measure * 100);
  return {
    version: /2004|CAM|^1\.3/i.test(schema) ? '2004' : '1.2',
    launchPath: target.pathname.slice(1) + target.search + target.hash,
    launchData: text(item.datafromlms ?? item.dataFromLMS),
    masteryScore: mastery === null ? null : Math.min(100, Math.max(0, mastery)),
    files: [...files.values()],
  };
}

export type Cmi = Record<string, string>;

/** Status and score in percent. As the standard asks, a mastery score decides over what the course says. */
export function resultFromCmi(cmi: Cmi, version: ScormVersion, masteryScore: number | null): { status: TrainingAttemptStatus; score: number | null } {
  const num = (key: string) => number(cmi[key]);
  const prefix = version === '2004' ? 'cmi.score' : 'cmi.core.score';
  const scaled = version === '2004' ? num('cmi.score.scaled') : null;
  const raw = num(`${prefix}.raw`);
  const max = num(`${prefix}.max`) || 100;
  const percent = scaled !== null ? scaled * 100 : raw !== null ? (raw / max) * 100 : null;
  const score = percent === null ? null : Math.round(Math.min(100, Math.max(0, percent)) * 100) / 100;

  let status: TrainingAttemptStatus;
  if (version === '2004') {
    const success = cmi['cmi.success_status'];
    status = success === 'failed' ? 'failed' : success === 'passed' || cmi['cmi.completion_status'] === 'completed' ? 'passed' : 'in_progress';
  } else {
    const lesson = cmi['cmi.core.lesson_status'] ?? '';
    status = lesson === 'failed' ? 'failed' : lesson === 'passed' || lesson === 'completed' ? 'passed' : 'in_progress';
  }
  if (status !== 'in_progress' && masteryScore !== null && score !== null) status = score >= masteryScore ? 'passed' : 'failed';
  return { status, score };
}
