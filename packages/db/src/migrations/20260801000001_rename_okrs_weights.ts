import type { Knex } from 'knex';
import { changeLogPolicies } from './20260501000001_positions.js';
import { BONUS_LOG_RULE } from './20260701000001_okrs_and_bonus_goals.js';

/**
 * 1. OKRs are called OKRs in the database and the API too: schaffe.goals → schaffe.okrs, goal_id → okr_id, … (§14.3).
 *    `goal_period` keeps its name, bonus goals use it as well. The change log is append-only: entries from before keep
 *    the old table and column names, so its rules know both.
 * 2. The weights of a person's bonus goals in a period must add up to 100 % (§14.2).
 */

const TABLES = ['goals', 'goal_key_results', 'goal_shares', 'goal_key_counters'];
const VIEWS = ['goals', 'goal_key_results', 'goal_shares'];
const TYPES = ['goal_visibility', 'goal_status'];
/** Functions with "goal" in their name; those with a body that names the tables are rewritten (`BODIES`). */
const FUNCTIONS = ['my_shared_goal_ids', 'goal_access', 'goal_access_can_edit', 'goal_access_by_id', 'goals_check', 'goal_rollup', 'goals_key'];
const BODIES = ['schaffe.my_shared_goal_ids', 'schaffe.goal_access', 'schaffe.goal_access_by_id', 'schaffe.goals_check', 'schaffe.goal_rollup', 'schaffe.goals_key', 'schaffe.bonus_goals_check', 'audit.log_change'];

const okrName = (s: string) => s.replace('goal', 'okr');
const bonusOr = (name: string) => (name.includes('bonus') ? name : okrName(name));

/** SQL in function bodies; `bonus_goal…` and `goal_period…` do not match. */
const okrBody = (s: string) =>
  s.replace(/\bmy_shared_goal_ids\b/g, 'my_shared_okr_ids').replace(/\bgoal_(?!period)/g, 'okr_').replace(/\bgoals(?=_|\b)/g, 'okrs').replace(/\bgoal\b/g, 'OKR');
const goalBody = (s: string) =>
  s.replace(/\bmy_shared_okr_ids\b/g, 'my_shared_goal_ids').replace(/\bokr_(?!ids\b)/g, 'goal_').replace(/\bokrs(?=_|\b)/g, 'goals');

async function renameAll(knex: Knex, toOkr: boolean): Promise<void> {
  const pair = (name: string) => (toOkr ? [name, bonusOr(name)] : [bonusOr(name), name]) as [string, string];
  const rename = async (kind: string, schema: string, names: string[]) => {
    for (const [from, to] of names.map(pair)) await knex.raw(`alter ${kind} ${schema}.${from} rename to ${to}`);
  };
  const [fromId, toId] = pair('goal_id');
  await rename('table', 'schaffe', TABLES);
  await rename('view', 'api', VIEWS);
  await rename('type', 'schaffe', TYPES);
  await rename('function', 'schaffe', FUNCTIONS);
  for (const name of ['goal_key_results', 'goal_shares']) {
    const [, table] = pair(name);
    await knex.raw(`alter table schaffe.${table} rename column ${fromId} to ${toId}; alter view api.${table} rename column ${fromId} to ${toId}`);
  }

  // constraints (with their indexes), other indexes, triggers and policies of the four tables
  const tables = TABLES.map((t) => `'schaffe.${pair(t)[1]}'::regclass`).join(', ');
  const [word, other] = pair('goal');
  const rows = async (sql: string) => ((await knex.raw(sql)) as { rows: { rel: string; name: string }[] }).rows;
  const to = (name: string) => name.replaceAll(word, other);
  for (const r of await rows(`select conrelid::regclass::text as rel, conname as name from pg_constraint where conrelid in (${tables}) and conname like '%${word}%'`))
    await knex.raw(`alter table ${r.rel} rename constraint ${r.name} to ${to(r.name)}`);
  for (const r of await rows(`select '' as rel, c.relname as name from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid in (${tables}) and c.relname like '%${word}%'`))
    await knex.raw(`alter index schaffe.${r.name} rename to ${to(r.name)}`);
  for (const r of await rows(`select tgrelid::regclass::text as rel, tgname as name from pg_trigger where tgrelid in (${tables}) and not tgisinternal`))
    await knex.raw(`alter trigger ${r.name} on ${r.rel} rename to ${to(r.name)}`);
  for (const r of await rows(`select polrelid::regclass::text as rel, polname as name from pg_policy where polrelid in (${tables})`))
    await knex.raw(`alter policy ${r.name} on ${r.rel} rename to ${to(r.name)}`);

  // bodies are text: they do not follow a rename (views, policies and triggers do)
  for (const name of BODIES) {
    const [schema, fn] = name.split('.') as [string, string];
    const { rows: defs } = (await knex.raw(`select pg_get_functiondef('${schema}.${pair(fn)[1]}'::regproc) as def`)) as { rows: { def: string }[] };
    const def = defs[0]!.def;
    const body = def.indexOf('\nAS $'); // keep the header: parameters cannot be renamed
    await knex.raw(def.slice(0, body) + (toOkr ? okrBody : goalBody)(def.slice(body)));
  }

  // the name of the id column is an argument of this trigger
  const [, shares] = pair('goal_shares');
  await knex.raw(`
    drop trigger ${shares}_audit on schaffe.${shares};
    create trigger ${shares}_audit after insert or update or delete on schaffe.${shares}
      for each row execute function audit.log_change('${toId}');
  `);
}

const SAME_SET = (r: string) => `b.person_id = ${r}.person_id and b.period = ${r}.period and b.period_start = ${r}.period_start`;

export async function up(knex: Knex): Promise<void> {
  await renameAll(knex, true);
  await knex.raw(String.raw`
    -- the OKR a change-log row is about, under its names before and after the rename
    create function schaffe.change_log_okr_id(table_name text, row_id uuid, old_data jsonb, new_data jsonb) returns uuid
      language sql immutable -- no SET clause: inlined into the change-log policy (built-in operators only)
      as $$ select case when $1 in ('okrs', 'okr_shares', 'goals', 'goal_shares') then $2
        else coalesce(coalesce($4, $3) ->> 'okr_id', coalesce($4, $3) ->> 'goal_id')::uuid end $$;
    ${changeLogPolicies(true, BONUS_LOG_RULE)
      .replaceAll(`table_name not like 'goal%'`, `(table_name not like 'okr%' and table_name not like 'goal%')`)
      .replaceAll('schaffe.change_log_goal_id', 'schaffe.change_log_okr_id')
      .replaceAll('schaffe.goals', 'schaffe.okrs')}
    drop function schaffe.change_log_goal_id(text, uuid, jsonb, jsonb);

    -- ── weights ────────────────────────────────────────────────────────────
    -- Goals are entered one by one, so an incomplete set can be saved — but it is no agreement: it can be neither
    -- acknowledged nor rated, and a set that stops adding up to 100 % loses its acknowledgements.
    -- The lock (per person) keeps an acknowledgement and a change of another goal of the set apart.

    create function schaffe.bonus_goals_complete() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        v_total numeric;
      begin
        if (new.acknowledged_at is not null and old.acknowledged_at is null)
            or (new.achievement is not null and new.achievement is distinct from old.achievement) then
          perform pg_advisory_xact_lock(hashtextextended(new.person_id::text, 0));
          select new.weight + coalesce(sum(b.weight), 0) into v_total from schaffe.bonus_goals b where ${SAME_SET('new')} and b.id <> new.id;
          if v_total <> 100 then
            raise exception 'the weights of all goals in this period must add up to 100 %%, they add up to % %%', trim_scale(v_total)
              using errcode = '23514';
          end if;
        end if;
        return new;
      end $$;
    -- by name after bonus_goals_check, which removes the acknowledgement of a changed goal
    create trigger bonus_goals_complete before update on schaffe.bonus_goals
      for each row execute function schaffe.bonus_goals_complete();

    create function schaffe.bonus_goals_weights() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        r schaffe.bonus_goals;
      begin
        foreach r in array array[old, new] loop
          continue when r.id is null;
          perform pg_advisory_xact_lock(hashtextextended(r.person_id::text, 0));
          if (select sum(b.weight) from schaffe.bonus_goals b where ${SAME_SET('r')}) <> 100 then
            update schaffe.bonus_goals b set acknowledged_at = null where ${SAME_SET('r')} and b.acknowledged_at is not null;
          end if;
        end loop;
        return null;
      end $$;
    create trigger bonus_goals_weights after insert or delete or update of weight, period, period_start on schaffe.bonus_goals
      for each row execute function schaffe.bonus_goals_weights();
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    drop trigger bonus_goals_weights on schaffe.bonus_goals;
    drop trigger bonus_goals_complete on schaffe.bonus_goals;
    drop function schaffe.bonus_goals_weights(), schaffe.bonus_goals_complete();
  `);
  await renameAll(knex, false);
  await knex.raw(String.raw`
    create function schaffe.change_log_goal_id(table_name text, row_id uuid, old_data jsonb, new_data jsonb) returns uuid
      language sql immutable
      as $$ select case when $1 in ('goals', 'goal_shares') then $2 else (coalesce($4, $3) ->> 'goal_id')::uuid end $$;
    -- entries under the new names stay in the append-only log, but the old rules cannot judge them: hidden
    ${changeLogPolicies(true, `${BONUS_LOG_RULE} and table_name not like 'okr%'`)}
    drop function schaffe.change_log_okr_id(text, uuid, jsonb, jsonb);
  `);
}
