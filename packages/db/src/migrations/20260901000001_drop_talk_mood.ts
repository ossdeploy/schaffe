import type { Knex } from 'knex';

/**
 * Growth talks lose the self-rated mood: schaffe.growth_talks.mood, api.growth_talks.mood and growth_talk_stats().avg_mood.
 * The ratings are deleted; `down` restores the column, not its values. The next migration erases them from the change log.
 */

/** [with mood, without mood] — each text occurs exactly once in the definition. */
type Edit = [string, string];

const CHECK_PERMISSIONS: Edit[] = [
  [
    `then 'summary' end,
            case when new.mood is not null then 'mood' end,`,
    `then 'summary' end,`,
  ],
  [`'shared_notes', 'mood', 'person_ack_at'`, `'shared_notes', 'person_ack_at'`],
  [`person_prep, shared_notes, mood, person_ack_at`, `person_prep, shared_notes, person_ack_at`],
];
const VIEW_WRITE: Edit[] = [
  [`shared_notes, summary, mood, person_ack_at)`, `shared_notes, summary, person_ack_at)`],
  [`new.summary, new.mood, new.person_ack_at)`, `new.summary, new.person_ack_at)`],
  [
    `else t.summary end,
            mood = case when new.mood is distinct from old.mood then new.mood else t.mood end,`,
    `else t.summary end,`,
  ],
];
const STATS: Edit[] = [
  [`scheduled integer, avg_mood numeric)`, `scheduled integer)`],
  [`as month, t.status, t.mood`, `as month, t.status`],
  [
    `as scheduled,
            avg(t.mood) filter (where t.status = 'completed') as avg_mood,
            count(t.mood) filter (where t.status = 'completed') as moods`,
    `as scheduled`,
  ],
  [
    `a.missed, a.scheduled,
          case
            when schaffe.request_role() = 'schaffe_service' then null
            when schaffe.request_role() <> 'schaffe_hr' and a.moods < 3 then null
            else round(a.avg_mood, 2)
          end`,
    `a.missed, a.scheduled`,
  ],
];
const VIEW: Edit[] = [[`t.summary,\n    t.mood,`, `t.summary,`]];

async function rewrite(knex: Knex, drop: boolean): Promise<void> {
  const definition = async (sql: string, edits: Edit[]) => {
    const { rows } = (await knex.raw(sql)) as { rows: { def: string }[] };
    let def = rows[0]!.def;
    for (const edit of edits) {
      const [from, to] = drop ? edit : [edit[1], edit[0]];
      if (def.split(from).length !== 2) throw new Error(`Unexpected definition, not found exactly once: ${from}`);
      def = def.replace(from, () => to);
    }
    return def;
  };
  const functionDef = (name: string, edits: Edit[]) => definition(`select pg_get_functiondef('${name}'::regproc) as def`, edits);

  const check = await functionDef('schaffe.growth_talks_check_permissions', CHECK_PERMISSIONS);
  const write = await functionDef('schaffe.growth_talks_view_write', VIEW_WRITE);
  const stats = await functionDef('api.growth_talk_stats', STATS);
  const view = await definition(`select pg_get_viewdef('api.growth_talks'::regclass) as def`, VIEW);

  // neither a column of a view nor the result type of a function can be removed in place
  await knex.raw('drop view api.growth_talks; drop function api.growth_talk_stats(int, uuid)');
  await knex.raw(`alter table schaffe.growth_talks ${drop ? 'drop column mood' : 'add column mood smallint check (mood between 1 and 5)'}`);
  await knex.raw(check);
  await knex.raw(write);
  await knex.raw(stats);
  await knex.raw(`create view api.growth_talks with (security_invoker = true) as ${view}`);
  await knex.raw(`
    create trigger growth_talks_write instead of insert or update or delete on api.growth_talks
      for each row execute function schaffe.growth_talks_view_write();
    comment on view api.growth_talks is 'Growth talks visible to the caller (person, host, current solid manager, HR) incl. content; prep is shared 3 days before the talk.';
    comment on function api.growth_talk_stats(int, uuid) is 'Monthly growth talk counts by status (month of scheduled_at, Europe/Berlin)${drop ? '' : ' and average mood'} over the coverage scope.';
    grant select, insert, update, delete on api.growth_talks to schaffe_employee, schaffe_hr;
    revoke execute on function api.growth_talk_stats(int, uuid) from public;
    grant execute on function api.growth_talk_stats(int, uuid) to schaffe_employee, schaffe_hr, schaffe_service;
  `);
}

export async function up(knex: Knex): Promise<void> {
  await rewrite(knex, true);
}

export async function down(knex: Knex): Promise<void> {
  await rewrite(knex, false);
}
