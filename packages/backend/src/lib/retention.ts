/** Scheduled deletion (specs/04-retention-and-erasure.md): the database decides what is due and counts what it deletes. */
import type { FastifyBaseLogger } from 'fastify';
import type { Knex } from 'knex';

export async function applyRetention(db: Knex, log: FastifyBaseLogger): Promise<void> {
  const { rows } = (await db.raw('select kind, person_id from schaffe.retention_due()')) as { rows: { kind: string; person_id: string }[] };
  let failed = 0;
  // one transaction each: a failure does not undo or block the others
  for (const { kind, person_id } of rows) {
    try {
      await db.raw('select schaffe.apply_retention(?, ?)', [kind, person_id]);
    } catch (err) {
      failed++;
      // no message: it could contain personal data
      log.error({ kind, code: (err as { code?: string }).code }, 'retention: deletion failed');
    }
  }
  if (rows.length > 0) log.info({ due: rows.length, failed }, 'retention run finished');
}
