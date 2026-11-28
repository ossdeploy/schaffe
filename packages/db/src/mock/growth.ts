/**
 * Growth talk mock data (docs/00_implementation_plan.md §10.4), seeded after the directory data inside the same
 * transaction.
 *
 * The plan is computed in TypeScript from the seeded directory (current people, solid managers, units → job
 * family) with a fixed-seed PRNG relative to `today`. It is applied as a chronological list of events per series
 * — series created by the manager, talks inserted (as the recurrence trigger would: by whoever completed /
 * cancelled the previous talk), preps by person and host, completion by the host, mood / acknowledgement by the
 * person, misses flipped by the HR admin, action items resolved by their owner — through a temporary plpgsql
 * function that sets kollege.actor / kollege.occurred_at per event. So the real audit trigger writes a backdated
 * change log with the right actors (private note bodies redacted), at a few thousand events per round trip.
 * The automatic recurrence is switched off for the seed (kollege.skip_growth_recurrence) because the plan
 * already contains every talk.
 */
import type { Knex } from 'knex';
import type { GrowthCadence } from '@kollege/shared';
import { UNITS, type Discipline } from './data.js';
import {
  FAMILIES,
  FAMILY_OF,
  type Family,
  GENERIC,
  GROWTH_TEMPLATES,
  ITEM_DETAILS,
  PRIVATE_NOTES,
  SUMMARY_CLOSINGS,
  SUMMARY_MIDDLES,
  SUMMARY_OPENERS,
  TEMPLATE_CADENCE_DURATION,
  type TemplateKey,
  UPCOMING_HOST_PREP,
  UPCOMING_PERSON_PREP,
} from './growth-data.js';
import { Rng, addDays, addMonths, maxDate } from './random.js';

const GROWTH_SEED = 20_260_201;
const EVENT_BATCH = 2500;
const CADENCE_MONTHS: Record<GrowthCadence, number> = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, annual: 12 };
const SLOTS = [9 * 60, 10 * 60, 10 * 60, 11 * 60, 13 * 60 + 30, 14 * 60, 15 * 60, 16 * 60];

export type GrowthSeedInput = {
  today: string;
  /** email → person id of the demo users */
  demo: Record<string, string>;
  hrAdmin: { id: string; email: string };
};

type Actor = { id: string; email: string; given: string };
type Person = Actor & { startDate: string; managerId: string; lineFrom: string; unitCode: string | null; isLead: boolean; family: Family };
type Item = { id: string; talkId: string; owner: Actor; host: Actor; createdAt: string; carriedFrom: string | null; title: string; details: string | null; dueDate: string | null };
type Event = { t: string; a: string; m: string; k: 'series' | 'talk' | 'item' | 'note' | 'talk_u' | 'item_u' | 'series_u'; id?: string; r: Record<string, unknown> };

type SeriesPlan = {
  person: Person;
  host: Actor;
  template: TemplateKey;
  cadence: GrowthCadence;
  /** occurrence dates, chronological; the last one is the open (scheduled) talk, or — for an ended series — the one cancelled at `endedOn` */
  dates: string[];
  slot: number;
  /** ended series: deactivated on this date */
  endedOn?: string;
  rich?: boolean;
  /** all past talks completed */
  forceCompleted?: boolean;
  /** the items of the last completed talk stay open */
  keepOpenLast?: boolean;
  /** prep the open talk (person + host) */
  prepOpen?: boolean;
};

// ─── time helpers (Europe/Berlin local → UTC ISO) ──────────────────────

const pad = (n: number) => String(n).padStart(2, '0');
const lastSunday = (year: number, month: number) => {
  const d = new Date(Date.UTC(year, month + 1, 0));
  return d.getUTCDate() - d.getUTCDay();
};
const berlinOffsetHours = (date: string): number => {
  const y = Number(date.slice(0, 4));
  return date >= `${y}-03-${pad(lastSunday(y, 2))}` && date < `${y}-10-${pad(lastSunday(y, 9))}` ? 2 : 1;
};
/** Berlin local date + minutes after midnight → ISO UTC */
const at = (date: string, minutes: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + (minutes - berlinOffsetHours(date) * 60) * 60_000).toISOString();
const plusMinutes = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString();
const isoMax = (a: string, b: string) => (a > b ? a : b);
const isoMin = (a: string, b: string) => (a < b ? a : b);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
/** Sat → Fri, Sun → Mon */
const weekdayOnly = (date: string) => (weekday(date) === 6 ? addDays(date, -1) : weekday(date) === 0 ? addDays(date, 1) : date);
/** date + months, moved to the same weekday (±3 days) — mirrors kollege.next_growth_occurrence */
const shiftSameWeekday = (date: string, months: number) => {
  const d = addMonths(date, months);
  return addDays(d, ((weekday(date) - weekday(d) + 10) % 7) - 3);
};

// ─── generator ─────────────────────────────────────────────────────────

class GrowthPlanner {
  readonly rng = new Rng(GROWTH_SEED);
  readonly events: Event[] = [];
  /** latest moment any seeded event may have (yesterday evening) */
  readonly limit: string;
  readonly templateIds = {} as Record<TemplateKey, string>;
  private readonly moods = new Map<string, number>();

  constructor(readonly today: string, readonly hr: Actor) {
    this.limit = at(addDays(today, -1), 19 * 60 + 30);
    for (const key of Object.keys(GROWTH_TEMPLATES) as TemplateKey[]) this.templateIds[key] = this.rng.uuid();
  }

  private ev(t: string, actor: Actor, k: Event['k'], r: Record<string, unknown>, id?: string) {
    this.events.push({ t: isoMin(t, this.limit), a: actor.id, m: actor.email, k, id, r });
  }

  private between(from: string, to: string): string {
    if (to <= from) return from;
    return new Date(Date.parse(from) + Math.floor(this.rng.next() * (Date.parse(to) - Date.parse(from)))).toISOString();
  }

  private vars(person: Person, host: Actor) {
    const f = FAMILIES[person.family];
    return { first: person.given, host: host.given, project: this.rng.pick(f.project), skill: this.rng.pick(f.skill), tool: this.rng.pick(f.tool), stakeholder: this.rng.pick(f.stakeholder) };
  }

  private fill(text: string, v: Record<string, string>): string {
    return text.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? k);
  }

  private sentences(key: string, family: Family, v: Record<string, string>, n: number): string {
    const alias: Record<string, string> = { development_areas: 'development', career_aspirations: 'career', year_in_review: 'reflection' };
    const own = FAMILIES[family].sentences[alias[key] ?? key] ?? [];
    const pool = [...own, ...own, ...(GENERIC[key] ?? [])];
    if (key === 'wellbeing' || key === 'pulse') n = 1; // these sentences are self-contained moods — never mix two
    const picked = new Set<string>();
    for (let i = 0; i < n * 4 && picked.size < n; i++) picked.add(this.rng.pick(pool));
    return [...picked].map((s) => this.fill(s, v)).join(' ');
  }

  private mood(personId: string): number {
    let base = this.moods.get(personId);
    if (base === undefined) this.moods.set(personId, (base = Number(this.rng.weighted({ '2': 1, '3': 3, '4': 5, '5': 2 }))));
    return Math.max(1, Math.min(5, base + this.rng.pick([-1, 0, 0, 0, 1])));
  }

  private sectionsOf(template: TemplateKey, owner: 'person' | 'host' | 'shared') {
    return GROWTH_TEMPLATES[template].sections.filter((s) => s.owner === owner);
  }

  private textMap(template: TemplateKey, owner: 'person' | 'host' | 'shared', p: Person, v: Record<string, string>, rich: boolean) {
    const out: Record<string, string> = {};
    for (const s of this.sectionsOf(template, owner)) {
      if (s.key === 'next_steps') continue;
      if (!rich && !this.rng.chance(0.8)) continue;
      out[s.key] = this.sentences(s.key, p.family, v, rich ? 3 : this.rng.int(1, 3));
    }
    return out;
  }

  private newItem(talkId: string, owner: Actor, host: Actor, p: Person, v: Record<string, string>, createdAt: string, date: string): Item {
    const f = FAMILIES[p.family];
    const details = this.rng.pick(ITEM_DETAILS);
    return {
      id: this.rng.uuid(), talkId, owner, host, createdAt, carriedFrom: null,
      title: this.fill(this.rng.pick(f.items), { ...v, project: this.rng.pick(f.project) }),
      details: details ? this.fill(details, v) : null,
      dueDate: this.rng.chance(0.75) ? addDays(date, this.rng.int(14, 70)) : null,
    };
  }

  private itemRow(it: Item) {
    return { id: it.id, talk_id: it.talkId, owner_id: it.owner.id, title: it.title, details: it.details, due_date: it.dueDate, status: 'open', done_at: null, carried_over_from_id: it.carriedFrom };
  }

  private resolve(it: Item, status: 'done' | 'dropped', when: string) {
    const t = isoMin(isoMax(when, it.createdAt), this.limit);
    this.ev(t, status === 'done' ? it.owner : it.host, 'item_u', { status, done_at: t }, it.id);
  }

  series(s: SeriesPlan) {
    const { person: p, host, template } = s;
    const rng = this.rng;
    const duration = TEMPLATE_CADENCE_DURATION[s.cadence] + (template === 'quarterly' && rng.chance(0.3) ? 15 : 0);
    const seriesId = rng.uuid();
    const createdAt = isoMin(at(addDays(s.dates[0]!, -rng.int(5, 20)), 8 * 60 + rng.int(0, 90)), plusMinutes(at(s.dates[0]!, s.slot), -60));
    this.ev(createdAt, host, 'series', {
      id: seriesId, person_id: p.id, host_id: host.id, template_id: this.templateIds[template], cadence: s.cadence,
      starts_on: s.dates[0], ends_on: null, preferred_duration_minutes: duration, active: true,
    });
    let insertAt = createdAt;
    let insertBy: Actor = host;
    let carried: Item[] = [];

    for (const [i, date] of s.dates.entries()) {
      const isLast = i === s.dates.length - 1;
      const scheduledAt = at(date, s.slot);
      const end = plusMinutes(scheduledAt, duration);
      const talkId = rng.uuid();
      this.ev(insertAt, insertBy, 'talk', {
        id: talkId, series_id: seriesId, person_id: p.id, host_id: host.id, template_id: this.templateIds[template],
        title: GROWTH_TEMPLATES[template].name, scheduled_at: scheduledAt, duration_minutes: duration, status: 'scheduled',
        completed_at: null, person_prep: {}, host_prep: {}, shared_notes: {}, summary: null, mood: null, person_ack_at: null,
      });
      const open = carried.map((orig) => {
        const copy: Item = { ...orig, id: rng.uuid(), talkId, createdAt: insertAt, carriedFrom: orig.id };
        this.ev(insertAt, insertBy, 'item', this.itemRow(copy));
        return copy;
      });
      const v = this.vars(p, host);

      if (isLast && !s.endedOn) {
        // the open talk: some carried items get done in the meantime, prep for talks in the next week
        if (!s.keepOpenLast) for (const it of open) if (rng.chance(0.3)) this.resolve(it, 'done', this.between(it.createdAt, this.limit));
        const soon = date >= this.today && date <= addDays(this.today, 7);
        const prepAt = at(addDays(this.today, -1), 17 * 60 + rng.int(0, 60));
        if (s.prepOpen || (soon && rng.chance(0.5))) {
          const first = this.sectionsOf(template, 'person')[0]!;
          const prep = s.prepOpen ? this.textMap(template, 'person', p, v, true) : {};
          prep[first.key] = `${this.fill(rng.pick(UPCOMING_PERSON_PREP), v)} ${prep[first.key] ?? ''}`.trim();
          this.ev(isoMax(prepAt, insertAt), p, 'talk_u', { person_prep: prep }, talkId);
        }
        if (s.prepOpen || (soon && rng.chance(0.4))) {
          const first = this.sectionsOf(template, 'host')[0]!;
          this.ev(isoMax(plusMinutes(prepAt, 75), insertAt), host, 'talk_u', {
            host_prep: { [first.key]: `${this.fill(rng.pick(UPCOMING_HOST_PREP), v)} ${this.sentences(first.key, p.family, v, 2)}` },
          }, talkId);
        }
        break;
      }
      if (isLast && s.endedOn) {
        const endedAt = isoMax(at(s.endedOn, 9 * 60 + rng.int(0, 120)), insertAt);
        this.ev(endedAt, host, 'talk_u', { status: 'cancelled' }, talkId);
        // the open items of an ended series are wrapped up at the handover
        for (const it of open) this.resolve(it, rng.chance(0.5) ? 'done' : 'dropped', endedAt);
        this.ev(endedAt, host, 'series_u', { active: false, ends_on: s.endedOn }, seriesId);
        break;
      }

      const canMiss = addDays(date, 21) < this.today;
      const status = s.forceCompleted ? 'completed' : rng.weighted(canMiss ? { completed: 80, cancelled: 8, missed: 12 } : { completed: 90, cancelled: 10 });

      // carried items: done before / during the talk, dropped in the talk, or still open
      const stillOpen: Item[] = [];
      for (const it of open) {
        const r = rng.next();
        if (r < 0.72) this.resolve(it, 'done', this.between(it.createdAt, isoMin(scheduledAt, this.limit)));
        else if (r < 0.8 && status === 'completed') this.resolve(it, 'dropped', plusMinutes(end, -10));
        else stillOpen.push(it);
      }

      if (status === 'completed') {
        const rich = !!s.rich;
        if (rich || rng.chance(0.65)) {
          this.ev(isoMax(at(addDays(date, -rng.int(1, 3)), 17 * 60 + rng.int(0, 120)), insertAt), p, 'talk_u', { person_prep: this.textMap(template, 'person', p, v, rich) }, talkId);
        }
        if (rich || rng.chance(0.45)) {
          this.ev(isoMax(at(addDays(date, -rng.int(1, 2)), 18 * 60 + rng.int(0, 90)), insertAt), host, 'talk_u', { host_prep: this.textMap(template, 'host', p, v, rich) }, talkId);
        }
        const nItems = rich ? rng.int(2, 3) : Number(rng.weighted({ '0': 3, '1': 5, '2': 4, '3': 1 }));
        const items: Item[] = [];
        for (let n = 0; n < nItems; n++) {
          const owner = rng.chance(0.75) ? p : host;
          const byPerson = owner === p && rng.chance(0.3);
          const it = this.newItem(talkId, owner, host, p, v, plusMinutes(end, -8 + n), date);
          this.ev(it.createdAt, byPerson ? p : host, 'item', this.itemRow(it));
          items.push(it);
        }
        const shared = this.textMap(template, 'shared', p, v, rich);
        shared.next_steps = [this.sentences('next_steps', p.family, v, 1), ...items.map((it) => `${it.owner === p ? p.given : host.given}: ${it.title}.`)].join(' ');
        const summary = [SUMMARY_OPENERS, SUMMARY_MIDDLES, SUMMARY_CLOSINGS].map((bank) => this.fill(rng.pick(bank), v)).join(' ');
        this.ev(end, host, 'talk_u', { status: 'completed', completed_at: end, shared_notes: shared, summary }, talkId);
        const follow = at(addDays(date, rng.int(0, 2)), 17 * 60 + rng.int(0, 150));
        if (rich || rng.chance(0.92)) {
          this.ev(isoMax(follow, plusMinutes(end, 5)), p, 'talk_u', { mood: this.mood(p.id), person_ack_at: rich || rng.chance(0.75) ? isoMin(isoMax(follow, plusMinutes(end, 5)), this.limit) : null }, talkId);
        }
        if ((rich && rng.chance(0.5)) || rng.chance(0.2)) {
          this.ev(plusMinutes(end, 12), host, 'note', { id: rng.uuid(), talk_id: talkId, author_id: host.id, body: this.fill(rng.pick(PRIVATE_NOTES), v) });
        }
        carried = [...stillOpen, ...items];
        insertAt = plusMinutes(end, 1);
        insertBy = host;
      } else if (status === 'cancelled') {
        const cancelAt = isoMax(at(addDays(date, -rng.int(1, 4)), 9 * 60 + rng.int(0, 400)), plusMinutes(insertAt, 1));
        this.ev(cancelAt, host, 'talk_u', { status: 'cancelled' }, talkId);
        carried = stillOpen;
        insertAt = plusMinutes(cancelAt, 1);
        insertBy = host;
      } else {
        const missAt = at(addDays(date, rng.int(15, 20)), 6 * 60 + rng.int(0, 30));
        this.ev(missAt, this.hr, 'talk_u', { status: 'missed' }, talkId);
        carried = stillOpen;
        insertAt = plusMinutes(missAt, 1);
        insertBy = this.hr;
      }
    }
  }

  /** occurrence dates ending with `anchor` (the open talk), back to `earliest`, all past ones before today */
  datesUntil(anchor: string, cadence: GrowthCadence, earliest: string): string[] {
    const out = [anchor];
    for (let k = 1; k < 200; k++) {
      const d = shiftSameWeekday(anchor, -k * CADENCE_MONTHS[cadence]);
      if (d < earliest) break;
      if (d < this.today && d < out[0]!) out.unshift(d);
    }
    return out;
  }
}

// ─── directory → plan ──────────────────────────────────────────────────

const unitDiscipline = (() => {
  const byCode = new Map(UNITS.map((u) => [u.code, u]));
  return (code: string | null): Discipline => {
    let u = code ? byCode.get(code) : undefined;
    while (u) {
      if (u.discipline) return u.discipline;
      u = u.parent ? byCode.get(u.parent) : undefined;
    }
    return 'exec';
  };
})();

export type GrowthSeedStats = Record<string, number>;

export async function seedGrowthTalks(trx: Knex.Transaction, input: GrowthSeedInput): Promise<GrowthSeedStats> {
  const { today, demo } = input;
  const employeeId = demo['employee@nordlicht.example']!;
  const managerId = demo['manager@nordlicht.example']!;

  const actors = new Map<string, Actor>();
  for (const r of (await trx.raw(`select id, given_name, email::text as email from kollege.people`)).rows as { id: string; given_name: string; email: string }[]) {
    actors.set(r.id, { id: r.id, email: r.email, given: r.given_name });
  }
  const hr = actors.get(input.hrAdmin.id)!;
  const people: Person[] = ((await trx.raw(`
    select p.id, p.start_date::text as start_date, r.manager_id, r.valid_from::text as line_from, u.code as unit_code,
      coalesce(m.role = 'lead', false) as is_lead
    from kollege.people p
    join kollege.reporting_lines r on r.person_id = p.id and r.line_type = 'solid' and kollege.is_current(r.valid_from, r.valid_to)
    left join kollege.memberships m on m.person_id = p.id and m.is_primary and kollege.is_current(m.valid_from, m.valid_to)
    left join kollege.org_units u on u.id = m.org_unit_id
    where kollege.person_status(p.start_date, p.end_date) in ('active', 'leaving') and p.worker_type <> 'contractor'
    order by p.employee_number`)).rows as { id: string; start_date: string; manager_id: string; line_from: string; unit_code: string | null; is_lead: boolean }[])
    .map((r) => ({
      ...actors.get(r.id)!, startDate: r.start_date, managerId: r.manager_id, lineFrom: r.line_from, unitCode: r.unit_code,
      isLead: r.is_lead, family: FAMILY_OF[unitDiscipline(r.unit_code)],
    }));
  const prevLine = (await trx.raw(
    `select manager_id, valid_from::text as valid_from, valid_to::text as valid_to from kollege.reporting_lines
     where person_id = ? and line_type = 'solid' and valid_to < current_date order by valid_to desc limit 1`,
    [employeeId],
  )).rows[0] as { manager_id: string; valid_from: string; valid_to: string } | undefined;

  const plan = new GrowthPlanner(today, hr);
  const rng = plan.rng;

  // manager@: 3 overdue reports and one talk today (deterministic picks among reports with enough history)
  const reports = rng.shuffle(people.filter((p) => p.managerId === managerId && p.id !== employeeId && maxDate(p.startDate, p.lineFrom) <= addDays(today, -120)));
  const forcedOverdue = new Set(reports.slice(0, 3).map((p) => p.id));
  const forcedToday = reports[3]?.id;

  for (const p of people) {
    const host = actors.get(p.managerId)!;
    const slot = rng.pick(SLOTS);
    if (p.id === employeeId) {
      // before the team move: quarterly with the previous manager (ended); since then quarterly with manager@
      if (prevLine) {
        const oldHost = actors.get(prevLine.manager_id)!;
        const moveDate = addDays(prevLine.valid_to, 1);
        const dates = [weekdayOnly(maxDate(addDays(today, -730), addDays(prevLine.valid_from, 30)))];
        while (dates[dates.length - 1]! < moveDate) dates.push(shiftSameWeekday(dates[0]!, 3 * dates.length));
        plan.series({ person: p, host: oldHost, template: 'quarterly', cadence: 'quarterly', dates, slot: 10 * 60, endedOn: moveDate, rich: true, forceCompleted: true });
      }
      const dates = plan.datesUntil(addDays(today, 5), 'quarterly', addDays(p.lineFrom, 3));
      plan.series({ person: p, host, template: 'quarterly', cadence: 'quarterly', dates, slot: 10 * 60, rich: true, forceCompleted: true, keepOpenLast: true, prepOpen: true });
      continue;
    }
    const forced = forcedOverdue.has(p.id) || p.id === forcedToday;
    if (!forced && !rng.chance(0.86)) continue;

    const cadence = rng.weighted<GrowthCadence>({ monthly: 20, bimonthly: 4, quarterly: 72, semiannual: 4 });
    const template: TemplateKey = cadence === 'monthly' ? 'monthly' : 'quarterly';
    // history: up to two years (monthly check-ins: about one year)
    const history = cadence === 'monthly' ? -300 - rng.int(0, 90) : -730 + rng.int(0, 240);
    const earliest = maxDate(addDays(p.startDate, 30 + rng.int(0, 30)), p.lineFrom, addDays(today, history));
    const cadenceDays = CADENCE_MONTHS[cadence] * 30;
    const roll = rng.next();
    let anchor: string;
    if (p.id === forcedToday) anchor = today;
    else if (forcedOverdue.has(p.id) || (roll < 0.14 && earliest <= addDays(today, -30) && p.managerId !== managerId)) anchor = maxDate(addDays(today, -rng.int(16, 50)), earliest);
    else if (roll < 0.19) anchor = addDays(today, -rng.int(1, 12));
    else anchor = addDays(today, rng.int(1, cadenceDays));
    if (p.id !== forcedToday) anchor = weekdayOnly(maxDate(anchor, earliest));
    plan.series({
      person: p, host, template, cadence, dates: plan.datesUntil(anchor, cadence, earliest),
      slot: p.id === forcedToday ? 15 * 60 : slot, prepOpen: p.id === forcedToday,
    });

    if (p.isLead && rng.chance(0.9)) {
      const annualEarliest = maxDate(addDays(p.startDate, 60), p.lineFrom, addDays(today, -730));
      const annualAnchor = weekdayOnly(maxDate(addDays(today, rng.int(10, 330)), annualEarliest));
      plan.series({ person: p, host, template: 'annual', cadence: 'annual', dates: plan.datesUntil(annualAnchor, 'annual', annualEarliest), slot: rng.pick(SLOTS) });
    }
  }

  // templates (HR admin, before the oldest series)
  const firstEvent = plan.events.reduce((min, e) => (e.t < min ? e.t : min), plan.limit);
  await trx.raw(`select set_config('kollege.actor', ?, true), set_config('kollege.actor_email', ?, true), set_config('kollege.occurred_at', ?, true)`, [
    hr.id, hr.email, plusMinutes(firstEvent, -60 * 24 * 14),
  ]);
  await trx('kollege.growth_talk_templates').insert(
    (Object.keys(GROWTH_TEMPLATES) as TemplateKey[]).map((key) => ({
      id: plan.templateIds[key], name: GROWTH_TEMPLATES[key].name, description: GROWTH_TEMPLATES[key].description,
      sections: JSON.stringify(GROWTH_TEMPLATES[key].sections), is_default: GROWTH_TEMPLATES[key].isDefault, archived: false,
      created_at: plusMinutes(firstEvent, -60 * 24 * 14), updated_at: plusMinutes(firstEvent, -60 * 24 * 14),
    })),
  );

  await trx.raw(`select set_config('kollege.skip_growth_recurrence', 'on', true)`);
  await trx.raw(String.raw`
    create or replace function pg_temp.kollege_growth_seed(events jsonb) returns void
      language plpgsql
      as $$
      declare
        e jsonb;
        r jsonb;
      begin
        for e in select value from jsonb_array_elements(events) loop
          perform set_config('kollege.actor', e ->> 'a', true), set_config('kollege.actor_email', e ->> 'm', true),
                  set_config('kollege.occurred_at', e ->> 't', true);
          r := (e -> 'r') || jsonb_build_object('created_at', e ->> 't', 'updated_at', e ->> 't');
          case e ->> 'k'
            when 'series' then
              insert into kollege.growth_talk_series select * from jsonb_populate_record(null::kollege.growth_talk_series, r);
            when 'talk' then
              insert into kollege.growth_talks select * from jsonb_populate_record(null::kollege.growth_talks, r);
            when 'item' then
              insert into kollege.growth_talk_action_items select * from jsonb_populate_record(null::kollege.growth_talk_action_items, r);
            when 'note' then
              insert into kollege.growth_talk_private_notes select * from jsonb_populate_record(null::kollege.growth_talk_private_notes, r);
            when 'talk_u' then
              update kollege.growth_talks t
              set (status, completed_at, person_prep, host_prep, shared_notes, summary, mood, person_ack_at) = (
                select x.status, x.completed_at, x.person_prep, x.host_prep, x.shared_notes, x.summary, x.mood, x.person_ack_at
                from jsonb_populate_record(t, e -> 'r') x)
              where t.id = (e ->> 'id')::uuid;
            when 'item_u' then
              update kollege.growth_talk_action_items a
              set (status, done_at) = (select x.status, x.done_at from jsonb_populate_record(a, e -> 'r') x)
              where a.id = (e ->> 'id')::uuid;
            when 'series_u' then
              update kollege.growth_talk_series s
              set (active, ends_on) = (select x.active, x.ends_on from jsonb_populate_record(s, e -> 'r') x)
              where s.id = (e ->> 'id')::uuid;
          end case;
        end loop;
      end $$`);
  for (let i = 0; i < plan.events.length; i += EVENT_BATCH) {
    await trx.raw(`select pg_temp.kollege_growth_seed(?::jsonb)`, [JSON.stringify(plan.events.slice(i, i + EVENT_BATCH))]);
  }
  await trx.raw(`drop function pg_temp.kollege_growth_seed(jsonb)`);
  await trx.raw(`select set_config('kollege.skip_growth_recurrence', '', true)`);

  const n = async (sql: string) => Number(((await trx.raw(sql)) as { rows: { n: string }[] }).rows[0]!.n);
  return {
    growth_events: plan.events.length,
    growth_series: await n(`select count(*) n from kollege.growth_talk_series`),
    growth_talks: await n(`select count(*) n from kollege.growth_talks`),
    completed: await n(`select count(*) n from kollege.growth_talks where status = 'completed'`),
    cancelled: await n(`select count(*) n from kollege.growth_talks where status = 'cancelled'`),
    missed: await n(`select count(*) n from kollege.growth_talks where status = 'missed'`),
    scheduled: await n(`select count(*) n from kollege.growth_talks where status = 'scheduled'`),
    overdue: await n(`select count(*) n from kollege.growth_talks where status = 'scheduled' and scheduled_at < now() - interval '14 days'`),
    action_items: await n(`select count(*) n from kollege.growth_talk_action_items`),
    open_items: await n(`select count(*) n from kollege.growth_talk_action_items where status = 'open'`),
    private_notes: await n(`select count(*) n from kollege.growth_talk_private_notes`),
  };
}
