/**
 * Builds the complete Nordlicht Group mock data set as plain rows (pure, deterministic for a given `today`).
 * The rows describe the *initial* state; `events` are the later changes (promotions, team moves, resignations,
 * relocations, org changes) that the seed applies as UPDATEs so the change log has realistic history.
 */
import {
  type Faker,
  fakerCS_CZ,
  fakerDA,
  fakerDE,
  fakerDE_AT,
  fakerDE_CH,
  fakerEN_GB,
  fakerES,
  fakerFI,
  fakerFR,
  fakerIT,
  fakerNL,
  fakerPL,
  fakerPT_PT,
  fakerSV,
} from '@faker-js/faker';
import { MOCK_USERS, type LineType, type MembershipRole, type OrgEdgeType, type OrgUnitKind, type WorkerType } from '@schaffe/shared';
import {
  ATTRIBUTE_DEFINITIONS,
  CONTRACTOR_COMPANIES,
  DISCIPLINES,
  END_REASONS,
  LANGUAGES_BY_COUNTRY,
  LOCATIONS,
  REMOTE_COUNTRIES,
  type Discipline,
  type LocationName,
  type Seniority,
  UNITS,
  type UnitDef,
} from './data.js';
import { Rng, addDays, addMonths, diffDays, maxDate, minDate, slug } from './random.js';

export const TARGET_PEOPLE = 900;
export const SEED = 20_260_101;
export const MOCK_DOMAIN = 'nordlicht.example';

// ─── row types (columns of the schaffe tables) ─────────────────────────

export type OrgUnitRow = {
  id: string; code: string; name: string; kind: OrgUnitKind; description: string; cost_center: string | null;
  valid_from: string; valid_to: string | null;
};
export type EdgeRow = { parent_id: string; child_id: string; edge_type: OrgEdgeType };
export type PersonRow = {
  id: string; employee_number: string; given_name: string; family_name: string; email: string; phone: string;
  job_title: string; worker_type: WorkerType; contractor_company: string | null; location: string; country_code: string;
  timezone: string; start_date: string; end_date: string | null; end_reason: string | null; avatar_url: null;
};
export type MembershipRow = {
  id: string; person_id: string; org_unit_id: string; role: MembershipRole; is_primary: boolean;
  allocation_percent: number; valid_from: string; valid_to: string | null;
};
export type LineRow = { id: string; person_id: string; manager_id: string; line_type: LineType; valid_from: string; valid_to: string | null };
export type AttributeRow = { id: string; person_id: string; attribute_key: string; value: unknown; valid_from: string; valid_to: string | null };

/** A row plus the date it was "created" in the system (drives the backdated change log). */
export type Timed<T> = { row: T; createdOn: string };

export type MockEvent =
  | { kind: 'promotion'; on: string; personId: string; jobTitle: string; seniorityAttrId: string; newAttr: AttributeRow }
  | { kind: 'move'; on: string; personId: string; oldMembershipId: string; newMembership: MembershipRow; oldLineId: string; newLine: LineRow;
      oldCostCenterAttrId: string | null; newCostCenterAttr: AttributeRow | null }
  | { kind: 'resignation'; on: string; personId: string; endDate: string; endReason: string }
  | { kind: 'relocation'; on: string; personId: string; location: string; countryCode: string; timezone: string; phone: string }
  | { kind: 'rename_unit'; on: string; unitId: string; name: string }
  | { kind: 'add_edge'; on: string; edge: EdgeRow };

export type MockData = {
  today: string;
  founding: string;
  orgUnits: Timed<OrgUnitRow>[];
  edges: Timed<EdgeRow>[];
  people: Timed<PersonRow>[];
  memberships: Timed<MembershipRow>[];
  lines: Timed<LineRow>[];
  attributes: Timed<AttributeRow>[];
  events: MockEvent[];
  demo: Record<string, string>; // email → person id
};

// ─── internal planning types ───────────────────────────────────────────

type Unit = { def: UnitDef; id: string; validFrom: string; validTo: string | null; costCenter: string | null; leadId?: string; depth: number };

type Plan = PersonRow & {
  unitCode: string;
  discipline: Discipline;
  seniority: Seniority;
  isLead: boolean;
  isDemo: boolean;
  /** resignation recorded later as an event (end_date/end_reason are null in the initial row) */
  resignation?: { on: string; endDate: string; endReason: string };
};

const NAME_LOCALES: Record<string, Faker> = {
  DE: fakerDE, AT: fakerDE_AT, CH: fakerDE_CH, NL: fakerNL, PT: fakerPT_PT, PL: fakerPL, ES: fakerES, IT: fakerIT,
  FR: fakerFR, SE: fakerSV, DK: fakerDA, GB: fakerEN_GB, CZ: fakerCS_CZ, FI: fakerFI,
};
const GERMAN_SURNAMES = [
  'Müller', 'Müller', 'Müller', 'Schmidt', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker',
  'Schulz', 'Hoffmann', 'Koch', 'Richter', 'Klein', 'Wolf', 'Schröder', 'Neumann', 'Schwarz', 'Braun', 'Zimmermann',
  'Krüger', 'Hofmann', 'Hartmann', 'Lange', 'Schmitt', 'Werner', 'Krause', 'Meier', 'Lehmann', 'Köhler', 'Möller',
  'Günther', 'Jäger', 'Vogel', 'Sommer', 'Fuchs', 'Peters', 'Lorenz', 'Kaiser', 'Seidel', 'Brandt', 'Böhm',
];
const COMMON_SURNAMES: Record<string, string[]> = {
  DE: GERMAN_SURNAMES,
  AT: [...GERMAN_SURNAMES, 'Gruber', 'Huber', 'Bauer', 'Wagner', 'Pichler', 'Steiner', 'Moser', 'Mayer', 'Hofer', 'Leitner'],
  CH: [...GERMAN_SURNAMES, 'Meier', 'Keller', 'Huber', 'Gerber', 'Brunner', 'Baumann', 'Frei', 'Zimmermann', 'Moser'],
};
const INTERNATIONAL = ['PL', 'ES', 'IT', 'FR', 'SE', 'NL', 'PT', 'DK', 'GB', 'CZ', 'FI', 'AT'] as const;

const LADDER: Record<'tech' | 'business', { seniority: Seniority; weight: number; prefix: string }[]> = {
  tech: [
    { seniority: 'junior', weight: 14, prefix: 'Junior ' },
    { seniority: 'mid', weight: 38, prefix: '' },
    { seniority: 'senior', weight: 33, prefix: 'Senior ' },
    { seniority: 'staff', weight: 10, prefix: 'Staff ' },
    { seniority: 'principal', weight: 5, prefix: 'Principal ' },
  ],
  business: [
    { seniority: 'junior', weight: 15, prefix: 'Junior ' },
    { seniority: 'mid', weight: 45, prefix: '' },
    { seniority: 'senior', weight: 32, prefix: 'Senior ' },
    { seniority: 'staff', weight: 8, prefix: 'Lead ' },
  ],
};

function titleFor(base: string, discipline: Discipline, seniority: Seniority): string {
  const ladder = DISCIPLINES[discipline].ladder;
  if (ladder === 'none') return base;
  const step = LADDER[ladder].find((s) => s.seniority === seniority);
  return `${step?.prefix ?? ''}${base}`;
}

export function generateMockData(today: string): MockData {
  const rng = new Rng(SEED);
  Object.values(NAME_LOCALES).forEach((f, i) => f.seed(SEED + i));

  const founding = `${addMonths(today, -12 * 12).slice(0, 7)}-01`;
  const created = (date: string) => minDate(maxDate(addDays(date, -21), addDays(founding, -30)), addDays(today, -1));

  // ── org units ──
  const units = new Map<string, Unit>();
  const divisionIdx = new Map<string, number>();
  const childCounter = new Map<string, number>();
  for (const def of UNITS) {
    const parent = def.parent ? units.get(def.parent) : undefined;
    let costCenter: string | null = null;
    if (def.kind === 'company') costCenter = 'CC-1000';
    else if (def.kind === 'division') {
      divisionIdx.set(def.code, divisionIdx.size + 2);
      costCenter = `CC-${divisionIdx.get(def.code)}000`;
    } else if ((def.kind === 'department' || def.kind === 'team') && parent?.costCenter) {
      const n = (childCounter.get(parent.def.code) ?? 0) + 1;
      childCounter.set(parent.def.code, n);
      const digits = parent.costCenter.slice(3).split('');
      const pos = def.kind === 'department' ? 1 : 2;
      digits[pos] = String(n);
      costCenter = `CC-${digits.join('')}`;
    }
    const m = def.matrix;
    units.set(def.code, {
      def,
      id: rng.uuid(),
      validFrom: m ? `${addMonths(today, -m.startedMonthsAgo).slice(0, 7)}-01` : founding,
      validTo: m?.endsInMonths ? addMonths(today, m.endsInMonths) : null,
      costCenter,
      depth: parent ? parent.depth + 1 : 0,
    });
  }
  const unit = (code: string): Unit => {
    const u = units.get(code);
    if (!u) throw new Error(`unknown unit ${code}`);
    return u;
  };
  const division = (code: string): Unit => {
    let u = unit(code);
    while (u.def.kind !== 'division' && u.def.parent) u = unit(u.def.parent);
    return u;
  };
  const childrenOf = (code: string) => UNITS.filter((d) => d.parent === code || d.secondary?.includes(code)).map((d) => d.code);
  const subtree = (code: string): Set<string> => {
    const out = new Set<string>([code]);
    const stack = [code];
    while (stack.length) for (const c of childrenOf(stack.pop()!)) if (!out.has(c)) { out.add(c); stack.push(c); }
    return out;
  };
  const locationsOf = (code: string): Partial<Record<LocationName, number>> => {
    let u: Unit | undefined = unit(code);
    while (u) {
      if (u.def.locations) return u.def.locations;
      u = u.def.parent ? unit(u.def.parent) : undefined;
    }
    return { Berlin: 6, Munich: 2, Hamburg: 1, Vienna: 1 };
  };
  const disciplineOf = (code: string): Discipline => unit(code).def.discipline ?? 'exec';

  // Org changes recorded as events (initial state differs from the final one).
  const RENAMED: Record<string, { initialName: string; monthsAgo: number }> = { 'MKT-PERF': { initialName: 'Online Marketing', monthsAgo: 15 } };
  const LATE_EDGES: Record<string, { parent: string; monthsAgo: number }> = { 'CHP-SEC': { parent: 'OPS-LEG', monthsAgo: 8 } };

  const orgUnits: Timed<OrgUnitRow>[] = [];
  const edges: Timed<EdgeRow>[] = [];
  const events: MockEvent[] = [];
  const eventDay = (date: string) => minDate(date, addDays(today, -1));

  for (const u of units.values()) {
    const rename = RENAMED[u.def.code];
    orgUnits.push({
      row: {
        id: u.id, code: u.def.code, name: rename?.initialName ?? u.def.name, kind: u.def.kind, description: u.def.description,
        cost_center: u.costCenter, valid_from: u.validFrom, valid_to: u.validTo,
      },
      createdOn: created(u.validFrom),
    });
    if (rename) events.push({ kind: 'rename_unit', on: eventDay(addMonths(today, -rename.monthsAgo)), unitId: u.id, name: u.def.name });
    const parents: [string, OrgEdgeType][] = [];
    if (u.def.parent) parents.push([u.def.parent, 'primary']);
    const late = LATE_EDGES[u.def.code];
    for (const s of u.def.secondary ?? []) if (s !== late?.parent) parents.push([s, 'secondary']);
    for (const [parentCode, edgeType] of parents) {
      const p = unit(parentCode);
      edges.push({ row: { parent_id: p.id, child_id: u.id, edge_type: edgeType }, createdOn: created(maxDate(p.validFrom, u.validFrom)) });
    }
    if (late) {
      events.push({ kind: 'add_edge', on: eventDay(addMonths(today, -late.monthsAgo)), edge: { parent_id: unit(late.parent).id, child_id: u.id, edge_type: 'secondary' } });
    }
  }

  // ── people ──
  const plans: Plan[] = [];
  const emails = new Set<string>();
  const demoByEmail = new Map<string, (typeof MOCK_USERS)[number]>(MOCK_USERS.map((u) => [u.email, u]));

  const sampleLocation = (code: string) => {
    const name = rng.weighted(locationsOf(code));
    if (name === 'Remote') {
      const total = REMOTE_COUNTRIES.reduce((s, c) => s + c.weight, 0);
      let r = rng.next() * total;
      const c = REMOTE_COUNTRIES.find((x) => (r -= x.weight) < 0) ?? REMOTE_COUNTRIES[0]!;
      return { location: 'Remote', country: c.country, timezone: c.timezone, phonePrefix: c.phone };
    }
    const l = LOCATIONS[name];
    return { location: name, country: l.country, timezone: l.timezone, phonePrefix: l.phone };
  };
  const phone = (prefix: string) => `${prefix} ${rng.int(100, 999)} ${rng.int(1000, 9999)}`;
  const nameFor = (country: string) => {
    const localeKey = rng.chance(0.25) ? rng.pick(INTERNATIONAL) : country;
    const f = NAME_LOCALES[localeKey] ?? fakerDE;
    const given = f.person.firstName();
    // faker's German surname list is flat; real German-speaking teams are full of Müllers and Schmidts.
    const common = COMMON_SURNAMES[localeKey];
    const family = common && rng.chance(0.35) ? rng.pick(common) : f.person.lastName();
    return { given, family };
  };
  const emailFor = (given: string, family: string, contractor: boolean) => {
    const base = `${contractor ? 'ext.' : ''}${slug(given)}.${slug(family)}`;
    let email = `${base}@${MOCK_DOMAIN}`;
    for (let i = 2; emails.has(email); i++) email = `${base}${i}@${MOCK_DOMAIN}`;
    emails.add(email);
    return email;
  };
  /** days back from today, skewed towards recent hires (the company grew) */
  const recentStart = (maxYears: number, minDaysAgo = 1) => {
    const maxDays = Math.min(diffDays(today, founding), Math.round(maxYears * 365));
    return addDays(today, -Math.max(minDaysAgo, Math.round(maxDays * Math.pow(rng.next(), 1.5))));
  };

  type NewPerson = {
    unitCode: string; isLead: boolean; title: string; seniority: Seniority; workerType: WorkerType;
    start: string; end: string | null; endReason: string | null; demoEmail?: string; resignation?: Plan['resignation'];
  };
  const addPerson = (p: NewPerson): Plan => {
    const loc = sampleLocation(p.unitCode);
    const demo = p.demoEmail ? demoByEmail.get(p.demoEmail) : undefined;
    const name = demo ? { given: demo.givenName, family: demo.familyName } : nameFor(loc.country);
    const contractor = p.workerType === 'contractor';
    let email: string;
    if (demo) emails.add((email = demo.email));
    else email = emailFor(name.given, name.family, contractor);
    const plan: Plan = {
      id: rng.uuid(), employee_number: '', given_name: name.given, family_name: name.family, email,
      phone: phone(loc.phonePrefix), job_title: p.title, worker_type: p.workerType,
      contractor_company: contractor ? rng.pick(CONTRACTOR_COMPANIES) : null,
      location: demo ? 'Berlin' : loc.location, country_code: demo ? 'DE' : loc.country, timezone: demo ? 'Europe/Berlin' : loc.timezone,
      start_date: p.start, end_date: p.end, end_reason: p.endReason, avatar_url: null,
      unitCode: p.unitCode, discipline: disciplineOf(p.unitCode), seniority: p.seniority, isLead: p.isLead, isDemo: !!demo,
      resignation: p.resignation,
    };
    plans.push(plan);
    return plan;
  };

  // Leaders: CEO, division heads, department heads, team leads.
  const ceo = addPerson({ unitCode: 'NLG', isLead: true, title: 'Chief Executive Officer', seniority: 'executive', workerType: 'employee', start: founding, end: null, endReason: null, demoEmail: 'ceo@nordlicht.example' });
  unit('NLG').leadId = ceo.id;
  for (const def of UNITS) {
    if (def.kind !== 'division' && def.kind !== 'department' && def.kind !== 'team') continue;
    const isEng = division(def.code).def.code === 'ENG';
    const title = def.leadTitle ?? (def.kind === 'department' ? `Head of ${def.name}` : isEng ? `Engineering Team Lead, ${def.name}` : `Team Lead, ${def.name}`);
    const demoEmail = def.code === 'ENG-APP-WEB' ? 'manager@nordlicht.example' : undefined;
    const start =
      demoEmail ? addDays(today, -6 * 365 - 40)
      : def.kind === 'division' ? addDays(founding, rng.int(0, 900))
      : def.kind === 'department' ? addDays(founding, rng.int(100, 2600))
      : minDate(addDays(founding, rng.int(300, 3400)), addDays(today, -200));
    const lead = addPerson({
      unitCode: def.code, isLead: true, title, workerType: 'employee', start, end: null, endReason: null, demoEmail,
      seniority: def.kind === 'division' ? 'executive' : def.kind === 'department' ? 'head' : 'lead',
    });
    unit(def.code).leadId = lead.id;
  }
  const leadCount = plans.length;

  // Members of leaf units (teams, departments without teams, the company staff).
  const leafSizes = UNITS.filter((d) => d.size).map((d) => d.size!);
  const factor = (TARGET_PEOPLE - leadCount - 2) / (leafSizes.reduce((a, b) => a + b, 0) - 2);

  for (const def of UNITS) {
    if (!def.size) continue;
    const count = def.code === 'NLG' ? def.size : Math.round(def.size * factor);
    const d = DISCIPLINES[disciplineOf(def.code)];
    for (let i = 0; i < count; i++) {
      const base = def.code === 'NLG' ? d.titles[i % d.titles.length]! : rng.pick(d.titles);
      const typeRoll = rng.next();
      const workerType: WorkerType =
        def.code === 'NLG' ? 'employee'
        : typeRoll < d.contractorShare * 1.05 ? 'contractor'
        : typeRoll > 0.985 ? 'intern'
        : typeRoll > 0.96 ? 'working_student'
        : 'employee';
      const seniority: Seniority =
        workerType === 'intern' || workerType === 'working_student' ? 'junior'
        : d.ladder === 'none' ? 'mid'
        : rng.weighted(Object.fromEntries(LADDER[d.ladder].map((s) => [s.seniority, s.weight])) as Record<Seniority, number>);
      const title =
        workerType === 'intern' ? `Intern – ${base}`
        : workerType === 'working_student' ? `Working Student – ${base}`
        : titleFor(base, disciplineOf(def.code), seniority);

      let start: string;
      let end: string | null = null;
      let endReason: string | null = null;
      let resignation: Plan['resignation'];
      const statusRoll = rng.next();
      if (workerType === 'intern') {
        start = addDays(today, rng.int(-420, 30));
        end = addDays(start, 182);
        endReason = 'Internship completed';
      } else if (workerType === 'working_student') {
        start = addDays(today, rng.int(-900, 20));
        end = addDays(start, 730);
        endReason = 'Studies completed';
      } else if (workerType === 'contractor') {
        start = statusRoll < 0.04 ? addDays(today, rng.int(1, 60)) : recentStart(5, 30);
        if (rng.chance(0.45)) {
          end = maxDate(addDays(today, rng.int(-700, 400)), addDays(start, 90));
          endReason = 'End of contract';
        }
      } else if (statusRoll < 0.03) {
        start = addDays(today, rng.int(1, 60)); // preboarding
      } else if (statusRoll < 0.06) {
        start = recentStart(12, 120); // leaving
        const endDate = addDays(today, rng.int(1, 90));
        resignation = { on: eventDay(maxDate(addDays(start, 30), addDays(endDate, -rng.int(30, 90)))), endDate, endReason: rng.pick(END_REASONS) };
      } else if (statusRoll < 0.15) {
        const endDate = addDays(today, -rng.int(1, 730)); // left (alumni)
        start = maxDate(addDays(endDate, -rng.int(120, 8 * 365)), founding);
        resignation = { on: maxDate(start, addDays(endDate, -rng.int(30, 90))), endDate, endReason: rng.pick(END_REASONS) };
      } else {
        start = recentStart(12);
      }
      addPerson({ unitCode: def.code, isLead: false, title, seniority, workerType, start, end, endReason, resignation });
    }
  }

  // Demo users that are not leads: hr.admin + employee (overwrite two generated rows to keep the counts).
  const overwriteDemo = (unitCode: string, email: string, jobTitle: string, start: string, seniority: Seniority): Plan => {
    const target = plans.find((p) => p.unitCode === unitCode && !p.isLead && !p.isDemo && p.worker_type === 'employee');
    if (!target) throw new Error(`no member in ${unitCode}`);
    const demo = demoByEmail.get(email)!;
    emails.delete(target.email);
    emails.add(email);
    Object.assign(target, {
      given_name: demo.givenName, family_name: demo.familyName, email, job_title: jobTitle, start_date: start,
      end_date: null, end_reason: null, resignation: undefined, seniority, isDemo: true,
      location: 'Berlin', country_code: 'DE', timezone: 'Europe/Berlin', phone: phone('+49 30'),
    });
    return target;
  };
  overwriteDemo('PPL-HR-BP', 'hr.admin@nordlicht.example', 'HR Systems Manager', addDays(today, -7 * 365 - 12), 'senior');
  const employee = overwriteDemo('ENG-APP-WEB', 'employee@nordlicht.example', 'Senior Frontend Engineer', addDays(today, -3 * 365 - 75), 'senior');

  // Employee numbers by start date (contractors get EXT- numbers).
  [...plans]
    .sort((a, b) => (a.start_date === b.start_date ? a.id.localeCompare(b.id) : a.start_date.localeCompare(b.start_date)))
    .forEach((p, i) => {
      p.employee_number = p.worker_type === 'contractor' ? `EXT-${50001 + i}` : `NLG-${10001 + i}`;
    });

  const byId = new Map(plans.map((p) => [p.id, p]));
  const person = (id: string) => byId.get(id)!;
  const lastDay = (p: Plan) => p.resignation?.endDate ?? p.end_date;
  const isActiveNow = (p: Plan) => p.start_date <= today && !lastDay(p);

  // ── memberships & solid reporting lines ──
  const memberships: Timed<MembershipRow>[] = [];
  const primaryMembership = new Map<string, MembershipRow>();
  const solidLine = new Map<string, LineRow>();
  const lines: Timed<LineRow>[] = [];
  const addMembership = (m: Omit<MembershipRow, 'id'>): MembershipRow => {
    const row = { id: rng.uuid(), ...m };
    memberships.push({ row, createdOn: created(row.valid_from) });
    return row;
  };
  const dottedPairs = new Set<string>();
  const addLine = (l: Omit<LineRow, 'id'>): LineRow | undefined => {
    if (l.line_type === 'dotted') {
      const pair = `${l.person_id}|${l.manager_id}`;
      if (dottedPairs.has(pair) || solidLine.get(l.person_id)?.manager_id === l.manager_id) return undefined;
      dottedPairs.add(pair);
    }
    const row = { id: rng.uuid(), ...l };
    lines.push({ row, createdOn: created(row.valid_from) });
    return row;
  };
  /** first lead up the primary path (starting at `code`) who had started by `until` */
  const managerFor = (p: Plan, code: string | null, until: string): Plan => {
    let c = code;
    while (c) {
      const u = unit(c);
      if (u.leadId && u.leadId !== p.id && person(u.leadId).start_date <= until) return person(u.leadId);
      c = u.def.parent;
    }
    return ceo;
  };

  for (const p of plans) {
    const u = unit(p.unitCode);
    const end = p.end_date; // fixed-term end known up front; resignations close rows later
    primaryMembership.set(p.id, addMembership({
      person_id: p.id, org_unit_id: u.id, role: p.isLead ? 'lead' : 'member', is_primary: true, allocation_percent: 100,
      valid_from: maxDate(p.start_date, u.validFrom), valid_to: end,
    }));
    if (p.id === ceo.id) continue;
    const mgr = managerFor(p, p.isLead ? u.def.parent : p.unitCode, lastDay(p) ?? maxDate(today, p.start_date));
    solidLine.set(p.id, addLine({ person_id: p.id, manager_id: mgr.id, line_type: 'solid', valid_from: maxDate(p.start_date, mgr.start_date), valid_to: end })!);
  }

  // Deputies in the bigger teams.
  for (const def of UNITS) {
    if (def.kind !== 'team' || (def.size ?? 0) < 10) continue;
    const cands = plans.filter((p) => p.unitCode === def.code && !p.isLead && isActiveNow(p) && (p.seniority === 'senior' || p.seniority === 'staff'));
    const deputy = cands.length ? rng.pick(cands) : undefined;
    if (deputy) primaryMembership.get(deputy.id)!.role = 'deputy';
  }

  // ── matrix units: chapters, guilds, projects (non-primary memberships, dotted lines) ──
  const seniorityRank: Record<Seniority, number> = { junior: 0, mid: 1, senior: 2, staff: 3, principal: 4, lead: 3, head: 2, executive: 0 };
  for (const def of UNITS) {
    const m = def.matrix;
    if (!m) continue;
    const u = unit(def.code);
    const parentCodes = [def.parent!, ...(def.secondary ?? [])];
    const scope = new Set(parentCodes.flatMap((c) => [...subtree(c)]));
    const eligible = (p: Plan) => scope.has(p.unitCode) && isActiveNow(p) && p.start_date <= addDays(today, -45) && p.worker_type !== 'intern';
    const leadPool = plans
      .filter((p) => eligible(p) && subtree(def.parent!).has(p.unitCode) && p.worker_type === 'employee' && !p.isDemo && p.id !== ceo.id)
      .sort((a, b) => seniorityRank[b.seniority] - seniorityRank[a.seniority] || a.start_date.localeCompare(b.start_date));
    const lead = leadPool[rng.int(0, Math.min(3, leadPool.length - 1))];
    if (!lead) continue;
    u.leadId = lead.id;
    const from = (p: Plan) => minDate(maxDate(u.validFrom, p.start_date, addDays(u.validFrom, rng.int(0, 60))), addDays(today, -1));
    addMembership({ person_id: lead.id, org_unit_id: u.id, role: 'lead', is_primary: false, allocation_percent: m.allocation[1], valid_from: maxDate(u.validFrom, lead.start_date), valid_to: u.validTo });
    let members = rng.shuffle(plans.filter((p) => eligible(p) && p.id !== lead.id && !p.isDemo && p.id !== ceo.id)).slice(0, Math.round(m.members * 1.3));
    if (def.code === 'GLD-FE' || def.code === 'PRJ-AURORA') members = [employee, ...members.filter((p) => p.id !== employee.id)];
    for (const p of members) {
      const validFrom = from(p);
      addMembership({ person_id: p.id, org_unit_id: u.id, role: 'member', is_primary: false, allocation_percent: rng.int(m.allocation[0] / 5, m.allocation[1] / 5) * 5, valid_from: validFrom, valid_to: u.validTo });
      if (m.dotted) {
        addLine({ person_id: p.id, manager_id: lead.id, line_type: 'dotted', valid_from: maxDate(validFrom, lead.start_date), valid_to: u.validTo });
      }
    }
  }

  // Extra dotted lines along the secondary edges: Analytics → Controlling, Data Protection → CISO,
  // Solution Engineering → Professional Services.
  const dottedTo = (fromUnit: string, toUnit: string, leadsOnly: boolean, share: number) => {
    const target = person(unit(toUnit).leadId!);
    for (const p of plans) {
      if (p.unitCode !== fromUnit || p.isLead !== leadsOnly || !isActiveNow(p) || !rng.chance(share)) continue;
      addLine({ person_id: p.id, manager_id: target.id, line_type: 'dotted', valid_from: maxDate(p.start_date, target.start_date), valid_to: null });
    }
  };
  dottedTo('ENG-DATA-BI', 'FIN-CTRL', true, 1);
  dottedTo('ENG-DATA-BI', 'FIN-CTRL', false, 0.3);
  dottedTo('OPS-LEG-DP', 'ENG-SEC', true, 1);
  dottedTo('SAL-OPS-SE', 'CS-PS', false, 0.6);

  // ── attributes ──
  const attributes: Timed<AttributeRow>[] = [];
  const addAttr = (personId: string, key: string, value: unknown, validFrom: string, push = true): AttributeRow => {
    const row = { id: rng.uuid(), person_id: personId, attribute_key: key, value, valid_from: validFrom, valid_to: null };
    if (push) attributes.push({ row, createdOn: created(validFrom) });
    return row;
  };
  const seniorityAttr = new Map<string, AttributeRow>();
  const costCenterAttr = new Map<string, AttributeRow>();
  for (const p of plans) {
    const s = p.start_date;
    seniorityAttr.set(p.id, addAttr(p.id, 'seniority', p.seniority, s));
    const level = p.worker_type === 'working_student' ? 50 : p.worker_type === 'employee' && !p.isLead ? rng.weighted({ '100': 84, '80': 12, '60': 4 }) : '100';
    addAttr(p.id, 'employment_level', Number(level), s);
    const cc = unit(p.unitCode).costCenter;
    if (cc) costCenterAttr.set(p.id, addAttr(p.id, 'cost_center', cc, s));
    addAttr(p.id, 'work_model', p.location === 'Remote' ? 'remote' : rng.weighted({ hybrid: 60, office: 25, remote: 15 }), s);
    const native = LANGUAGES_BY_COUNTRY[p.country_code] ?? 'German';
    const langs = new Set([native, 'English']);
    if (rng.chance(0.2)) langs.add(rng.pick(['German', 'French', 'Spanish', 'Italian', 'Dutch', 'Polish', 'Portuguese']));
    addAttr(p.id, 'languages', [...langs].join(', '), s);
    addAttr(p.id, 'security_clearance', DISCIPLINES[p.discipline].clearance ? rng.chance(0.85) : rng.chance(0.04), s);
  }

  // Parental leave, then part-time for a year, then back to the old level; planned retirement. A PRNG of its own keeps all other data as it was.
  const lifeRng = new Rng(SEED + 1);
  for (const p of plans) {
    const isDemoEmployee = p.id === employee.id;
    if (p.worker_type !== 'employee' || !isActiveNow(p) || (p.isDemo && !isDemoEmployee)) continue;
    const level = attributes.find((a) => a.row.person_id === p.id && a.row.attribute_key === 'employment_level')!.row;
    const add = (key: string, value: unknown, from: string, to: string | null) =>
      attributes.push({ row: { id: lifeRng.uuid(), person_id: p.id, attribute_key: key, value, valid_from: from, valid_to: to }, createdOn: created(from) });
    if (isDemoEmployee || (diffDays(today, p.start_date) > 900 && lifeRng.chance(0.12))) {
      const from = addDays(p.start_date, isDemoEmployee ? 300 : lifeRng.int(200, 700));
      const back = addDays(from, isDemoEmployee ? 180 : lifeRng.int(60, 365));
      const full = addDays(back, 365);
      if (isDemoEmployee) level.value = 100;
      add('parental_leave', true, from, addDays(back, -1));
      if (Number(level.value) > 50 && back <= today) {
        level.valid_to = addDays(back, -1);
        add('employment_level', 50, back, full <= today ? addDays(full, -1) : null);
        if (full <= today) add('employment_level', level.value, full, null);
      }
    } else if (diffDays(today, p.start_date) > 1500 && lifeRng.chance(0.08)) {
      add('retirement_date', addMonths(`${today.slice(0, 7)}-01`, lifeRng.int(4, 60)), addDays(today, -lifeRng.int(5, 200)), null);
    }
  }

  // ── history events ──
  // Resignations (leaving + alumni employees): end date recorded by HR some weeks before the last day.
  for (const p of plans) {
    if (p.resignation) events.push({ kind: 'resignation', on: p.resignation.on, personId: p.id, endDate: p.resignation.endDate, endReason: p.resignation.endReason });
  }

  // Promotions: the initial row carries the previous title/seniority.
  const previous: Partial<Record<Seniority, Seniority>> = { mid: 'junior', senior: 'mid', staff: 'senior', principal: 'staff' };
  for (const p of plans) {
    const prev = previous[p.seniority];
    if (!prev || p.isLead || p.worker_type !== 'employee' || !isActiveNow(p) || diffDays(today, p.start_date) < 730) continue;
    if (!(p.isDemo && p.id === employee.id) && !rng.chance(0.14)) continue;
    const ladder = DISCIPLINES[p.discipline].ladder;
    if (ladder === 'none') continue;
    const base = LADDER[ladder].reduce((t, s) => (s.prefix && t.startsWith(s.prefix) ? t.slice(s.prefix.length) : t), p.job_title);
    const on = eventDay(addDays(today, -rng.int(20, 650)));
    const attr = seniorityAttr.get(p.id)!;
    attr.value = prev;
    events.push({ kind: 'promotion', on, personId: p.id, jobTitle: p.job_title, seniorityAttrId: attr.id, newAttr: addAttr(p.id, 'seniority', p.seniority, on, false) });
    p.job_title = titleFor(base, p.discipline, prev);
  }

  // Team moves within the division (the demo employee moved from Integrations to Web a year ago).
  const teamsByDivision = new Map<string, string[]>();
  for (const def of UNITS) {
    if (def.kind !== 'team') continue;
    const d = division(def.code).def.code;
    teamsByDivision.set(d, [...(teamsByDivision.get(d) ?? []), def.code]);
  }
  for (const p of plans) {
    if (p.isLead || p.worker_type !== 'employee' || !isActiveNow(p) || p.unitCode === 'NLG') continue;
    const isDemoEmployee = p.id === employee.id;
    if (p.isDemo && !isDemoEmployee) continue;
    if (!isDemoEmployee && !rng.chance(0.05)) continue;
    const options = (teamsByDivision.get(division(p.unitCode).def.code) ?? []).filter((c) => c !== p.unitCode);
    if (!options.length) continue;
    const oldCode = isDemoEmployee ? 'ENG-APP-INT' : rng.pick(options);
    const newUnit = unit(p.unitCode);
    const newLead = person(newUnit.leadId!);
    const oldUnit = unit(oldCode);
    const oldMgr = managerFor(p, oldCode, today);
    const lineFrom = maxDate(p.start_date, oldMgr.start_date);
    const on = isDemoEmployee ? addDays(today, -365) : addDays(today, -rng.int(30, 600));
    if (on <= addDays(lineFrom, 60) || on <= addDays(p.start_date, 90) || on <= newLead.start_date) continue;

    // Initial state: member of the old team, reporting to its lead.
    const primary = primaryMembership.get(p.id)!;
    const finalRole = primary.role;
    const finalUnitId = primary.org_unit_id;
    primary.org_unit_id = oldUnit.id;
    primary.role = 'member';
    const line = solidLine.get(p.id)!;
    const finalManager = line.manager_id;
    line.manager_id = oldMgr.id;
    line.valid_from = lineFrom;
    const ccAttr = costCenterAttr.get(p.id) ?? null;
    let newCc: AttributeRow | null = null;
    if (ccAttr && oldUnit.costCenter && oldUnit.costCenter !== ccAttr.value) {
      newCc = addAttr(p.id, 'cost_center', ccAttr.value, on, false);
      ccAttr.value = oldUnit.costCenter;
    }
    events.push({
      kind: 'move', on, personId: p.id, oldMembershipId: primary.id,
      newMembership: { id: rng.uuid(), person_id: p.id, org_unit_id: finalUnitId, role: finalRole, is_primary: true, allocation_percent: 100, valid_from: on, valid_to: null },
      oldLineId: line.id,
      newLine: { id: rng.uuid(), person_id: p.id, manager_id: finalManager, line_type: 'solid', valid_from: on, valid_to: null },
      oldCostCenterAttrId: newCc ? ccAttr!.id : null, newCostCenterAttr: newCc,
    });
  }

  // Eventful timelines for the demo logins. Past records are written directly, not as events.
  const demoRng = new Rng(SEED + 2);
  const demoUser = (name: string) => plans.find((p) => p.email === `${name}@${MOCK_DOMAIN}`)!;
  const addDemoAttr = (p: Plan, key: string, value: unknown, from: string, to: string | null = null) =>
    attributes.push({ row: { id: demoRng.uuid(), person_id: p.id, attribute_key: key, value, valid_from: from, valid_to: to }, createdOn: created(from) });
  const setLevel = (p: Plan, level: number, from: string) => {
    const open = attributes.find((a) => a.row.person_id === p.id && a.row.attribute_key === 'employment_level' && a.row.valid_to === null)!.row;
    if (open.valid_from === p.start_date) open.value = 100;
    open.valid_to = addDays(from, -1);
    addDemoAttr(p, 'employment_level', level, from);
  };
  /** the units before the current one, each until the day the next one starts */
  const setEarlierUnits = (p: Plan, steps: { code: string; days: number }[]) => {
    let from = p.start_date;
    for (const { code, days } of steps) {
      const to = addDays(from, days - 1);
      memberships.push({ row: { ...primaryMembership.get(p.id)!, id: demoRng.uuid(), org_unit_id: unit(code).id, role: 'member', valid_from: from, valid_to: to }, createdOn: from });
      lines.push({ row: { ...solidLine.get(p.id)!, id: demoRng.uuid(), manager_id: managerFor(p, code, from).id, valid_from: from, valid_to: to }, createdOn: from });
      from = addDays(to, 1);
    }
    primaryMembership.get(p.id)!.valid_from = from;
    solidLine.get(p.id)!.valid_from = from;
    return from;
  };

  addDemoAttr(ceo, 'parental_leave', true, addDays(ceo.start_date, 900), addDays(ceo.start_date, 1019));
  setLevel(ceo, 60, addDays(ceo.start_date, 1020));
  setLevel(ceo, 80, addDays(ceo.start_date, 1400));
  setLevel(ceo, 100, addDays(ceo.start_date, 1900));
  setLevel(ceo, 80, addDays(today, 370));
  addDemoAttr(ceo, 'retirement_date', addMonths(`${today.slice(0, 7)}-01`, 30), addDays(today, -30));

  const hrAdmin = demoUser('hr.admin');
  setEarlierUnits(hrAdmin, [{ code: 'PPL-TAL', days: 700 }, { code: 'PPL-LND', days: 600 }]);
  addDemoAttr(hrAdmin, 'parental_leave', true, addDays(hrAdmin.start_date, 1500), addDays(hrAdmin.start_date, 1849));
  setLevel(hrAdmin, 50, addDays(hrAdmin.start_date, 1850));
  setLevel(hrAdmin, 75, addDays(hrAdmin.start_date, 2200));
  setLevel(hrAdmin, 100, addDays(today, 120));

  const manager = demoUser('manager');
  const leadFrom = setEarlierUnits(manager, [{ code: 'ENG-APP-MOB', days: 400 }, { code: 'ENG-APP-INT', days: 400 }]);
  // until then the team reported to the head of the department
  const headOfDepartment = solidLine.get(manager.id)!.manager_id;
  for (const { row } of [...lines]) {
    if (row.manager_id !== manager.id || row.line_type !== 'solid' || row.valid_from >= leadFrom) continue;
    if ((lastDay(person(row.person_id)) ?? leadFrom) < leadFrom) row.manager_id = headOfDepartment;
    else {
      lines.push({ row: { ...row, id: demoRng.uuid(), manager_id: headOfDepartment, valid_to: addDays(leadFrom, -1) }, createdOn: leadFrom });
      row.valid_from = leadFrom;
    }
  }
  addDemoAttr(manager, 'parental_leave', true, addDays(manager.start_date, 1200), addDays(manager.start_date, 1259));
  setLevel(manager, 80, addDays(manager.start_date, 1260));
  setLevel(manager, 100, addDays(manager.start_date, 1700));
  addDemoAttr(manager, 'parental_leave', true, addDays(today, 75), addDays(today, 134));

  setLevel(employee, 80, addDays(today, 60));

  // absent today: parental leave or, without a reason, something else
  for (const p of plans) {
    if (p.isDemo || p.worker_type !== 'employee' || !isActiveNow(p) || p.start_date > addDays(today, -200) || !demoRng.chance(0.025)) continue;
    const hadLeave = attributes.some((a) => a.row.person_id === p.id && a.row.attribute_key === 'parental_leave');
    addDemoAttr(p, !hadLeave && demoRng.chance(0.5) ? 'parental_leave' : 'out_of_office', true, addDays(today, -demoRng.int(5, 90)), addDays(today, demoRng.int(10, 120)));
  }

  // Relocations.
  for (const p of plans) {
    if (p.isDemo || !isActiveNow(p) || diffDays(today, p.start_date) < 400 || !rng.chance(0.03)) continue;
    const from = sampleLocation(p.unitCode);
    if (from.location === p.location) continue;
    events.push({ kind: 'relocation', on: addDays(today, -rng.int(15, 380)), personId: p.id, location: p.location, countryCode: p.country_code, timezone: p.timezone, phone: p.phone });
    Object.assign(p, { location: from.location, country_code: from.country, timezone: from.timezone, phone: phone(from.phonePrefix) });
  }

  events.sort((a, b) => a.on.localeCompare(b.on));
  // valid_from may have changed above (team moves) → recompute the creation dates (keeps FK order: a row is
  // never created before the people / units it references).
  for (const t of [...memberships, ...lines]) t.createdOn = created(t.row.valid_from);

  const people: Timed<PersonRow>[] = plans.map((p) => {
    const row: PersonRow = {
      id: p.id, employee_number: p.employee_number, given_name: p.given_name, family_name: p.family_name, email: p.email,
      phone: p.phone, job_title: p.job_title, worker_type: p.worker_type, contractor_company: p.contractor_company,
      location: p.location, country_code: p.country_code, timezone: p.timezone, start_date: p.start_date,
      end_date: p.end_date, end_reason: p.end_reason, avatar_url: null,
    };
    return { row, createdOn: created(p.start_date) };
  });

  return {
    today, founding, orgUnits, edges, people, memberships, lines, attributes, events,
    demo: Object.fromEntries(plans.filter((p) => p.isDemo).map((p) => [p.email, p.id])),
  };
}

export const attributeDefinitionRows = () =>
  ATTRIBUTE_DEFINITIONS.map((d) => ({ ...d, enum_values: d.enum_values ? [...d.enum_values] : null }));
