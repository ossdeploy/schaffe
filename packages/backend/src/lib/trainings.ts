/** Trainings: storing SCORM packages, starting a course, saving what it reports (docs/00_implementation_plan.md §18). */
import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { readScormPackage, resultFromCmi, type Cmi, type ScormVersion } from './scorm.js';

const PACKAGES = 'app_private.scorm_packages';
const FILES = 'app_private.scorm_files';
const STATES = 'app_private.scorm_states';
/** How long a started course may stay open. */
const LAUNCH_TTL_S = 12 * 3600;

interface Actor {
  sub: string;
  email: string | null;
}
const actAs = (trx: Knex.Transaction, actor: Actor) =>
  trx.raw(`select set_config('schaffe.actor', ?, true), set_config('schaffe.actor_email', ?, true)`, [actor.sub, actor.email ?? '']);

/** Stores the course of a training, replacing the one before. False if there is no such training. Throws ScormError. */
export async function storePackage(db: Knex, trainingId: string, fileName: string, zip: Buffer, actor: Actor): Promise<boolean> {
  const pkg = readScormPackage(zip);
  return db.transaction(async (trx) => {
    await actAs(trx, actor);
    const updated = await trx('schaffe.trainings').where({ id: trainingId }).update({ package_name: fileName, package_uploaded_at: trx.fn.now() });
    if (!updated) return false;
    await trx(PACKAGES).where({ training_id: trainingId }).delete();
    const [row] = await trx(PACKAGES)
      .insert({ training_id: trainingId, version: pkg.version, launch_path: pkg.launchPath, launch_data: pkg.launchData, mastery_score: pkg.masteryScore })
      .returning<{ id: string }[]>('id');
    for (const f of pkg.files) await trx(FILES).insert({ package_id: row!.id, path: f.path, content_type: f.contentType, content: f.content });
    return true;
  });
}

/** The attempt to open: the running or passed one, or a new one after a failure or when the training is due again. */
export async function startAttempt(db: Knex, trainingId: string, person: Actor, isHr: boolean): Promise<{ attemptId: string } | 'no_course' | 'not_assigned'> {
  return db.transaction(async (trx) => {
    await actAs(trx, person);
    await trx.raw('select pg_advisory_xact_lock(hashtext(?))', [`${trainingId}${person.sub}`]); // double click
    const pkg = await trx(PACKAGES).where({ training_id: trainingId }).first<{ id: string } | undefined>('id');
    if (!pkg) return 'no_course';
    const records = await trx('schaffe.training_records as r')
      .join('schaffe.training_assignments as a', 'a.id', 'r.assignment_id')
      .where({ 'a.training_id': trainingId, 'r.person_id': person.sub })
      .whereNull('r.ended_on')
      .select<{ completed_on: string | null }[]>('r.completed_on');
    if (records.length === 0 && !isHr) return 'not_assigned'; // HR may look at every course

    const last = await trx('schaffe.training_attempts')
      .where({ training_id: trainingId, person_id: person.sub })
      .orderBy('started_at', 'desc')
      .first<{ id: string; status: string } | undefined>('id', 'status');
    let attemptId = last?.id;
    if (!last || last.status === 'failed' || (last.status === 'passed' && records.some((r) => !r.completed_on))) {
      const [row] = await trx('schaffe.training_attempts').insert({ training_id: trainingId, person_id: person.sub }).returning<{ id: string }[]>('id');
      attemptId = row!.id;
    }
    // a bookmark means nothing to another version of the course
    await trx.raw(
      `insert into ${STATES} as s (attempt_id, package_id) values (?, ?)
       on conflict (attempt_id) do update set package_id = excluded.package_id, cmi = '{}', seq = 0 where s.package_id <> excluded.package_id`,
      [attemptId!, pkg.id],
    );
    return { attemptId: attemptId! };
  });
}

interface Launch {
  packageId: string;
  version: ScormVersion;
  launchPath: string;
  launchData: string;
  masteryScore: number | null;
  cmi: Cmi;
  title: string;
  personId: string;
  personName: string;
  personEmail: string;
}

/** What the player needs; null if the attempt or the version of the course it runs is gone. */
export async function loadLaunch(db: Knex, attemptId: string): Promise<Launch | null> {
  const { rows } = (await db.raw(
    `select p.id as "packageId", p.version, p.launch_path as "launchPath", p.launch_data as "launchData", p.mastery_score::float as "masteryScore", s.cmi,
       t.title, h.id as "personId", h.family_name || ', ' || h.given_name as "personName", h.email::text as "personEmail"
     from ${STATES} s join ${PACKAGES} p on p.id = s.package_id join schaffe.trainings t on t.id = p.training_id
     join schaffe.training_attempts a on a.id = s.attempt_id join schaffe.people h on h.id = a.person_id
     where s.attempt_id = ?`,
    [attemptId],
  )) as { rows: Launch[] };
  return rows[0] ?? null;
}

/** False if the course is gone. Of two open windows the later save wins; a pass counts from either. */
export async function saveProgress(db: Knex, attemptId: string, seq: number, cmi: Cmi): Promise<boolean> {
  const launch = await loadLaunch(db, attemptId);
  if (!launch) return false;
  const { status, score } = resultFromCmi(cmi, launch.version, launch.masteryScore);
  await db.transaction(async (trx) => {
    await actAs(trx, { sub: launch.personId, email: launch.personEmail });
    await trx(STATES).where({ attempt_id: attemptId }).andWhere('seq', '<=', seq).update({ cmi: JSON.stringify(cmi), seq });
    await trx.raw('select schaffe.record_training_result(?, ?, ?)', [attemptId, status, score]);
  });
  return true;
}

export interface ScormFile {
  contentType: string;
  size: number;
  read: (start: number, end: number) => Promise<Buffer>;
}
export async function findFile(db: Knex, attemptId: string, path: string): Promise<ScormFile | null> {
  const file = () => db(`${FILES} as f`).join(`${STATES} as s`, 's.package_id', 'f.package_id').where({ 's.attempt_id': attemptId, 'f.path': path });
  const row = await file().first<{ content_type: string; size: number } | undefined>('f.content_type', db.raw('octet_length(f.content) as size'));
  if (!row) return null;
  return {
    contentType: row.content_type,
    size: row.size,
    read: async (start, end) => {
      const part = await file().first<{ part: Buffer } | undefined>(db.raw('substring(f.content from ? for ?) as part', [start + 1, end - start + 1]));
      return part?.part ?? Buffer.alloc(0);
    },
  };
}

/** Records follow joiners, transfers and leavers; runs with the periodic cleanup. */
export async function syncTrainingRecords(db: Knex): Promise<void> {
  await db.transaction(async (trx) => {
    await actAs(trx, { sub: 'service:trainings', email: null });
    await trx.raw('select schaffe.sync_training_records()');
  });
}

// ── launch token ─────────────────────────────────────────────────────────
// The course host has no session. The token in the path gives access to the files and the progress of one attempt, nothing else.

const sign = (secret: string, value: string) => crypto.createHmac('sha256', secret).update(`scorm:${value}`).digest('base64url');

export function launchToken(secret: string, attemptId: string, now = Date.now()): string {
  const value = `${attemptId}.${Math.floor(now / 1000) + LAUNCH_TTL_S}`;
  return `${value}.${sign(secret, value)}`;
}

/** The attempt id, or null if the token is forged or expired. */
export function verifyLaunchToken(secret: string, token: string, now = Date.now()): string | null {
  const [attemptId = '', exp = '', signature = ''] = token.split('.');
  const expected = Buffer.from(sign(secret, `${attemptId}.${exp}`));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  return Number(exp) * 1000 > now ? attemptId : null;
}
