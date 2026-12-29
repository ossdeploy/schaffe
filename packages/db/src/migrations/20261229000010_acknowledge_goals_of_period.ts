import type { Knex } from 'knex';

/** The employee acknowledges all goals of a period at once; a change of one of them removes the acknowledgement of all. */

const SAME_SET = (r: string) => `b.person_id = ${r}.person_id and b.period = ${r}.period and b.period_start = ${r}.period_start`;
const CONTENT = (r: string) => `(${r}.title, ${r}.description, ${r}.period, ${r}.period_start, ${r}.weight, ${r}.okr_ids)`;

const removeAcknowledgements = (always: boolean) => `
  create or replace function schaffe.bonus_goals_weights() returns trigger
    language plpgsql security definer
    set search_path = pg_catalog
    as $$
    declare
      r schaffe.bonus_goals;
    begin
      ${always ? `if tg_op = 'UPDATE' and ${CONTENT('new')} is not distinct from ${CONTENT('old')} then return null; end if;` : ''}
      foreach r in array array[old, new] loop
        continue when r.id is null;
        perform pg_advisory_xact_lock(hashtextextended(r.person_id::text, 0));
        ${always ? '' : `if (select sum(b.weight) from schaffe.bonus_goals b where ${SAME_SET('r')}) <> 100 then`}
          update schaffe.bonus_goals b set acknowledged_at = null where ${SAME_SET('r')} and b.acknowledged_at is not null;
        ${always ? '' : 'end if;'}
      end loop;
      return null;
    end $$;
  drop trigger bonus_goals_weights on schaffe.bonus_goals;
  create trigger bonus_goals_weights after insert or delete or update of ${always ? 'title, description, okr_ids, ' : ''}weight, period, period_start
    on schaffe.bonus_goals for each row execute function schaffe.bonus_goals_weights();`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    ${removeAcknowledgements(true)}
    drop function api.acknowledge_bonus_goal(uuid, timestamptz);

    -- goals: what the employee read, [{"id", "updated_at"}]; it must be the whole set as it is now
    create function api.acknowledge_bonus_goals(goals jsonb) returns void
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        r schaffe.bonus_goals;
      begin
        -- waits for a change in progress: the statements below see its result
        perform 1 from schaffe.bonus_goals b where b.person_id = schaffe.current_person_id() order by b.id for update;
        perform pg_advisory_xact_lock(hashtextextended(schaffe.current_person_id()::text, 0));
        select b.* into r from schaffe.bonus_goals b where b.id = ($1 -> 0 ->> 'id')::uuid and b.person_id = schaffe.current_person_id();
        if not found or exists (
            select 1 from (select b.id, b.updated_at from schaffe.bonus_goals b where ${SAME_SET('r')}) b
            full join jsonb_to_recordset($1) as s(id uuid, updated_at timestamptz) on s.id = b.id and s.updated_at = b.updated_at
            where b.id is null or s.id is null) then
          raise exception 'These goals have changed or are not yours to acknowledge. Reload and read them again.';
        end if;
        update schaffe.bonus_goals b set acknowledged_at = now() where ${SAME_SET('r')} and b.acknowledged_at is null;
      end $$;
    comment on function api.acknowledge_bonus_goals(jsonb) is
      'The employee acknowledges all their goals of one period as last read: [{"id", "updated_at"}] of every goal.';
    revoke execute on function api.acknowledge_bonus_goals(jsonb) from public;
    grant execute on function api.acknowledge_bonus_goals(jsonb) to schaffe_employee, schaffe_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop function api.acknowledge_bonus_goals(jsonb);
    ${removeAcknowledgements(false)}
    create function api.acknowledge_bonus_goal(bonus_goal_id uuid, seen_updated_at timestamptz) returns void
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      begin
        update schaffe.bonus_goals b set acknowledged_at = now()
          where b.id = $1 and b.updated_at = $2 and b.person_id = schaffe.current_person_id() and b.acknowledged_at is null;
        if not found then
          raise exception 'This goal has changed or is not yours to acknowledge. Reload and read it again.';
        end if;
      end $$;
    comment on function api.acknowledge_bonus_goal(uuid, timestamptz) is
      'The employee acknowledges their goal as last read (updated_at of the row they saw).';
    revoke execute on function api.acknowledge_bonus_goal(uuid, timestamptz) from public;
    grant execute on function api.acknowledge_bonus_goal(uuid, timestamptz) to schaffe_employee, schaffe_hr;
  `);
}
