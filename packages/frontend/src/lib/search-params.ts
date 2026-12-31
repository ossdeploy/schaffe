/** URL search-param parsing for routes (TanStack Router `validateSearch`). Arrays are comma-separated. */
import { PERSON_STATUSES, TRAINING_STATUSES, WORKER_TYPES, type TrainingStatus, type WorkerType } from '@schaffe/shared';
import { isoDate } from '@/lib/format';
import { parsePeriodKey } from '@/lib/okrs';
import { CHANGE_LOG_AREAS, type ChangeLogArea } from '@/api/changeLog';
import { PEOPLE_SORT_FIELDS, type PeopleFilters, type PeopleSortField, type StatusFilter } from '@/api/people';

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : typeof v === 'number' ? String(v) : undefined);
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String).filter(Boolean) : (str(v)?.split(',').map((s) => s.trim()).filter(Boolean) ?? []);
const posInt = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** People directory search params — exactly what appears in the URL. */
export interface PeopleSearch {
  q?: string;
  status?: StatusFilter;
  type?: string;
  unit?: string;
  /** `0` = only the unit itself */
  sub?: 0;
  loc?: string;
  sort?: PeopleSortField;
  desc?: 1;
  page?: number;
  size?: number;
  /** default: headcount chart */
  view?: 'map';
  /** months in the headcount chart, default 24 */
  months?: 12 | 36;
}

const STATUS_FILTERS: readonly string[] = ['current', 'all', ...PERSON_STATUSES];

export function validatePeopleSearch(raw: Record<string, unknown>): PeopleSearch {
  const out: PeopleSearch = {};
  const q = str(raw.q);
  if (q) out.q = q;
  const status = str(raw.status);
  if (status && STATUS_FILTERS.includes(status) && status !== 'current') out.status = status as StatusFilter;
  const types = list(raw.type).filter((t) => (WORKER_TYPES as readonly string[]).includes(t));
  if (types.length) out.type = types.join(',');
  const unit = str(raw.unit);
  if (unit) out.unit = unit;
  if (unit && String(raw.sub) === '0') out.sub = 0;
  const loc = list(raw.loc);
  if (loc.length) out.loc = loc.join(',');
  const sort = str(raw.sort);
  if (sort && (PEOPLE_SORT_FIELDS as readonly string[]).includes(sort) && sort !== 'display_name') out.sort = sort as PeopleSortField;
  if (String(raw.desc) === '1' || raw.desc === true) out.desc = 1;
  const page = posInt(raw.page);
  if (page && page > 1) out.page = page;
  const size = posInt(raw.size);
  if (size && [10, 25, 50, 100].includes(size) && size !== 25) out.size = size;
  if (raw.view === 'map') out.view = 'map';
  const months = Number(raw.months);
  if (months === 12 || months === 36) out.months = months;
  return out;
}

export function toPeopleFilters(s: PeopleSearch): PeopleFilters {
  return {
    q: s.q,
    status: s.status ?? 'current',
    workerType: list(s.type) as WorkerType[],
    orgUnit: s.unit,
    sub: s.sub !== 0,
    location: list(s.loc),
    sort: s.sort,
    desc: s.desc === 1,
    page: s.page ?? 1,
    pageSize: s.size ?? 25,
  };
}

export interface PersonSearch {
  /** default: organisation */
  tab?: 'job' | 'timeline' | 'growth' | 'employment' | 'history';
}
export function validatePersonSearch(raw: Record<string, unknown>): PersonSearch {
  const tab = str(raw.tab);
  return tab === 'job' || tab === 'timeline' || tab === 'growth' || tab === 'employment' || tab === 'history' ? { tab } : {};
}

export interface OrgUnitsSearch {
  tab?: 'graph' | 'list' | 'tree';
  q?: string;
  /** hidden kinds, comma-separated */
  hide?: string;
  /** HR: show the structure of this past day, `YYYY-MM-DD` */
  on?: string;
  /** list: see UrlTable */
  sort?: string;
  kind?: string;
}

export function validateOrgUnitsSearch(raw: Record<string, unknown>): OrgUnitsSearch {
  const out: OrgUnitsSearch = {};
  const tab = str(raw.tab);
  if (tab === 'list' || tab === 'tree') out.tab = tab;
  const q = str(raw.q);
  if (q) out.q = q;
  const hide = list(raw.hide);
  if (hide.length) out.hide = hide.join(',');
  const on = str(raw.on);
  if (on && /^\d{4}-\d{2}-\d{2}$/.test(on) && !Number.isNaN(Date.parse(on)) && on <= isoDate()) out.on = on;
  const sort = str(raw.sort);
  if (sort) out.sort = sort;
  const kind = str(raw.kind);
  if (kind) out.kind = kind;
  return out;
}

export interface ChangesSearch {
  /** default `directory` */
  area?: Exclude<ChangeLogArea, 'directory'>;
}
export function validateChangesSearch(raw: Record<string, unknown>): ChangesSearch {
  const area = str(raw.area);
  return area && area !== 'directory' && (CHANGE_LOG_AREAS as readonly string[]).includes(area) ? { area: area as ChangesSearch['area'] } : {};
}

export interface OkrsSearch {
  /** `2026`, `2026-Q4` or `2026-12`; default: the current quarter */
  period?: string;
  /** org unit id; default: the company, or every unit with `owner` */
  unit?: string;
  /** `me`: OKRs I own (or a unit I lead); `below`: also those of the units and people below me and what is aligned to mine */
  owner?: 'me' | 'below';
}
export function validateOkrsSearch(raw: Record<string, unknown>): OkrsSearch {
  const out: OkrsSearch = {};
  const period = str(raw.period);
  if (period && parsePeriodKey(period)) out.period = period;
  const unit = str(raw.unit);
  if (unit && /^[0-9a-f-]{36}$/i.test(unit)) out.unit = unit;
  const owner = str(raw.owner);
  if (owner === 'me' || owner === 'below') out.owner = owner;
  return out;
}

export interface GoalsSearch {
  /** `2026`, `2026-Q4` or `2026-12`; default: the current one of the existing periods */
  period?: string;
  /** default: my own goals; `all` is HR's */
  scope?: 'team' | 'all';
  /** id of a direct report: only their goals, without the frame of the app and without names of others, to share the screen */
  meeting?: string;
}
export function validateGoalsSearch(raw: Record<string, unknown>): GoalsSearch {
  const out: GoalsSearch = {};
  const period = str(raw.period);
  if (period && parsePeriodKey(period)) out.period = period;
  const scope = str(raw.scope);
  if (scope === 'team' || scope === 'all') out.scope = scope;
  const meeting = str(raw.meeting);
  if (meeting) out.meeting = meeting;
  return out;
}

export interface PointInTimeSearch {
  /** `YYYY-MM-DDTHH:mm:ssZ` */
  at?: string;
  q?: string;
}
export function validatePointInTimeSearch(raw: Record<string, unknown>): PointInTimeSearch {
  const out: PointInTimeSearch = {};
  const at = str(raw.at);
  if (at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at) && !Number.isNaN(Date.parse(at))) out.at = at;
  const q = str(raw.q);
  if (q) out.q = q;
  return out;
}

export interface PositionsSearch {
  /** default `open` */
  status?: 'all';
  q?: string;
  /** org unit id; includes the units below */
  unit?: string;
}
export function validatePositionsSearch(raw: Record<string, unknown>): PositionsSearch {
  const out: PositionsSearch = {};
  if (str(raw.status) === 'all') out.status = 'all';
  const q = str(raw.q);
  if (q) out.q = q;
  const unit = str(raw.unit);
  if (unit && /^[0-9a-f-]{36}$/i.test(unit)) out.unit = unit;
  return out;
}

export interface TrainingsSearch {
  /** default: my trainings; `compliance` for line managers and HR, `courses` for HR */
  tab?: 'compliance' | 'courses';
  /** org unit id; includes the units below */
  unit?: string;
  training?: string;
  /** default `past_due` */
  status?: Exclude<TrainingStatus, 'past_due'> | 'all';
  q?: string;
  /** weeks in the chart, default 26 */
  weeks?: 52;
  /** see UrlTable */
  sort?: string;
}
export function validateTrainingsSearch(raw: Record<string, unknown>): TrainingsSearch {
  const out: TrainingsSearch = {};
  const tab = str(raw.tab);
  if (tab === 'compliance' || tab === 'courses') out.tab = tab;
  const unit = str(raw.unit);
  if (unit && /^[0-9a-f-]{36}$/i.test(unit)) out.unit = unit;
  const training = str(raw.training);
  if (training && /^[0-9a-f-]{36}$/i.test(training)) out.training = training;
  const status = str(raw.status);
  if (status && status !== 'past_due' && ['all', ...TRAINING_STATUSES].includes(status)) out.status = status as TrainingsSearch['status'];
  const q = str(raw.q);
  if (q) out.q = q;
  if (Number(raw.weeks) === 52) out.weeks = 52;
  const sort = str(raw.sort);
  if (sort) out.sort = sort;
  return out;
}

export const splitList = list;

export interface LoginSearch {
  returnTo?: string;
  /** set by the backend after a failed OIDC callback */
  error?: string;
}
export function validateLoginSearch(raw: Record<string, unknown>): LoginSearch {
  const out: LoginSearch = {};
  const r = str(raw.returnTo);
  // only same-origin paths
  if (r && r.startsWith('/') && !r.startsWith('//') && !r.includes('\\')) out.returnTo = r;
  const e = str(raw.error);
  if (e) out.error = e;
  return out;
}

/** `/connect`: the code the command line shows, or the request of an AI assistant. */
export function validateConnectSearch(raw: Record<string, unknown>): { code?: string } {
  const code = str(raw.code);
  return code ? { code } : {};
}

/** `/deadlines` search params. */
export interface DeadlinesSearch {
  /** default: the current year */
  year?: number;
  sort?: string;
  page?: number;
}

export function validateDeadlinesSearch(raw: Record<string, unknown>): DeadlinesSearch {
  const out: DeadlinesSearch = {};
  const year = posInt(raw.year);
  if (year && year > 999 && year < 10_000) out.year = year;
  const sort = str(raw.sort);
  if (sort) out.sort = sort;
  const page = posInt(raw.page);
  if (page) out.page = page;
  return out;
}

export type GrowthTab = 'my' | 'team' | 'org';
export type GrowthTeamFilter = 'all' | 'overdue' | 'none' | 'soon';

/** `/growth-talks` search params. */
export interface GrowthSearch {
  /** default: my talks, else my team, else the organisation */
  tab?: GrowthTab;
  /** team tab: include indirect reports */
  scope?: 'all';
  /** team tab: quick filter */
  f?: Exclude<GrowthTeamFilter, 'all'>;
  q?: string;
  /** organisation tab: org unit filter */
  unit?: string;
  /** organisation tab: months in the chart (default 12) */
  months?: 24;
  /** see UrlTable */
  sort?: string;
}

export function validateGrowthSearch(raw: Record<string, unknown>): GrowthSearch {
  const out: GrowthSearch = {};
  const tab = str(raw.tab);
  if (tab === 'my' || tab === 'team' || tab === 'org') out.tab = tab;
  if (str(raw.scope) === 'all') out.scope = 'all';
  const f = str(raw.f);
  if (f === 'overdue' || f === 'none' || f === 'soon') out.f = f;
  const q = str(raw.q);
  if (q) out.q = q;
  const unit = str(raw.unit);
  if (unit && /^[0-9a-f-]{36}$/i.test(unit)) out.unit = unit;
  if (Number(raw.months) === 24) out.months = 24;
  const sort = str(raw.sort);
  if (sort) out.sort = sort;
  return out;
}

/** `/admin/settings` search params. */
export interface SettingsSearch {
  /** default: features */
  tab?: 'retention';
}
export const validateSettingsSearch = (raw: Record<string, unknown>): SettingsSearch => (raw.tab === 'retention' ? { tab: raw.tab } : {});

/** `/org-units/$orgUnitId` search params. */
export interface OrgUnitSearch {
  /** default: overview */
  tab?: 'people' | 'statistics' | 'history';
}
export const validateOrgUnitSearch = (raw: Record<string, unknown>): OrgUnitSearch =>
  raw.tab === 'people' || raw.tab === 'statistics' || raw.tab === 'history' ? { tab: raw.tab } : {};

/** `/job-titles` search params. */
export function validateJobTitlesSearch(raw: Record<string, unknown>): { q?: string } {
  const q = str(raw.q);
  return q ? { q } : {};
}
