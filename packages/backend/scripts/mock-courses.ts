/**
 * Adds five real SCORM courses to the running mock database, assigned to the whole company (`pnpm mock:courses`, part of `pnpm mock`).
 * They are other people's work and too large for the repository: downloaded once into tmp/courses, then taken from there.
 * A course that cannot be loaded is skipped with a warning, so that `pnpm mock` also starts offline.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createKnex } from '../src/lib/sessions.js';
import { storePackage } from '../src/lib/trainings.js';

const HR = 'hr.admin@blackforest-sensors.example';
const CACHE = path.resolve(import.meta.dirname, '../../../tmp/courses');

// sha256: courses are foreign code, so only the version that was looked at is taken
const COURSES = [
  {
    file: 'ncsc-top-tips.zip', title: 'Top tips for staff', description: 'Phishing, passwords, devices and reporting. By the UK National Cyber Security Centre, Open Government Licence v3.0.',
    url: 'https://www.ncsc.gov.uk/sites/default/files/documents/top-tips-for-staff-scorm2004_2-r3iBVOaw.zip', sha256: '34af9bf3e9e6789afff400a1cd35e79d14025a3e1c11b1b00ae5bc4aa7a86f9e',
  },
  {
    file: 'it-security-essentials.zip', title: 'Workplace IT security essentials', description: 'For everybody who uses work computers, e-mail and cloud services. By FreeSCORM (Venture App Studio), FreeSCORM Free Course License.',
    url: 'https://freescorm.com/download/bc187967-f50f-465f-9955-d2a9a7827401', sha256: '79da9735c48b4e19667ad83e1fdb3fcc115612a726d9b282b6f4c7c418f466e9',
  },
  {
    file: 'secure-code-development.zip', title: 'Secure code development', description: 'Secure coding, also with AI agents. By Richard Finlay Tweed and others (github.com/RichardoC/secure-code-training), CC BY-SA 4.0.',
    url: 'https://github.com/RichardoC/secure-code-training/releases/download/0.0.9/Secure_code_development_scorm.zip', sha256: 'bb1ec5773adf6085c4520927a0038ed4f8515c9e91e280d61e2409c44cb5bf71',
  },
  {
    file: 'ergonomics-awareness.zip', title: 'Ergonomics awareness', description: 'Recognise strain at work and adjust your workplace. By FreeSCORM (Venture App Studio), FreeSCORM Free Course License.',
    url: 'https://freescorm.com/download/6425c5b6-a237-4e3d-94cc-12650b6ba88a', sha256: 'c1f7f9e4a9d597c34c2ccc75ffbb35367351d8dcbf534d671c97af682d51f099',
  },
  {
    file: 'snack-safety.zip', title: 'Mandatory annual snack safety training', description: 'A short joke course with a quiz, 70 % to pass. By xtoscorm.com, MIT License.',
    url: 'https://xtoscorm.com/scorm-example/download/snack-safety-scorm2004.zip', sha256: '7c19a69387adde792f095f1e42b20531d4621fe8528cf3ba2a655cf77890151a',
  },
];

async function load(course: (typeof COURSES)[number]): Promise<Buffer> {
  const isExpected = (zip: Buffer) => createHash('sha256').update(zip).digest('hex') === course.sha256;
  const file = path.join(CACHE, course.file);
  const cached = await readFile(file).catch(() => null);
  if (cached && isExpected(cached)) return cached;
  // some of these sites refuse unknown clients
  const res = await fetch(course.url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${course.url} answered ${res.status}`);
  const zip = Buffer.from(await res.arrayBuffer());
  if (!isExpected(zip)) throw new Error(`${course.url} is no longer the version that was checked`);
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, zip);
  return zip;
}

const url = process.env.DATABASE_URL;
if (!url || new URL(url).pathname !== '/schaffe_mock') throw new Error('only for the mock database: pnpm mock:courses');
const db = createKnex(url);
try {
  const hr = (await db('schaffe.people').where({ email: HR }).first('id')) as { id: string } | undefined;
  const company = (await db('schaffe.org_units').where({ code: 'BFS' }).first('id')) as { id: string } | undefined;
  if (!hr || !company) throw new Error('no demo data: run pnpm mock:db first');
  for (const course of COURSES) {
    if (await db('schaffe.trainings').where({ title: course.title }).first('id')) continue;
    try {
      const zip = await load(course);
      await db.transaction(async (trx) => {
        await trx.raw(`select set_config('schaffe.actor', ?, true), set_config('schaffe.actor_email', ?, true)`, [hr.id, HR]);
        const [training] = await trx('schaffe.trainings').insert({ title: course.title, description: course.description }).returning<{ id: string }[]>('id');
        await storePackage(trx, training!.id, course.file, zip, { sub: hr.id, email: HR });
        // the trigger creates a record for everybody in the unit
        await trx('schaffe.training_assignments').insert({ training_id: training!.id, org_unit_id: company.id, due_on: trx.raw('current_date + 30') });
      });
      console.log(`Course added: ${course.title}`);
    } catch (err) {
      console.warn(`Course skipped: ${course.title}: ${(err as Error).message}`);
    }
  }
} finally {
  await db.destroy();
}
