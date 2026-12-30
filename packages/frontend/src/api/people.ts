import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Person, PersonStatus, WorkerType } from '@schaffe/shared';
import { inList, pgQuote, rest, restAll, restCount, type RestParam } from './client';
import { qk } from './keys';
import { fetchDescendants } from './orgUnits';
import { isoDate } from '@/lib/format';
import { tr } from '@/lib/i18n';

export type StatusFilter = 'current' | 'all' | PersonStatus;

export interface PeopleFilters {
  q?: string;
  status?: StatusFilter;
  workerType?: WorkerType[];
  orgUnit?: string;
  /** include people of descendant units (default true) */
  sub?: boolean;
  location?: string[];
  sort?: PeopleSortField;
  desc?: boolean;
  page?: number;
  pageSize?: number;
}

export const PEOPLE_SORT_FIELDS = [
  'display_name',
  'family_name',
  'job_title',
  'primary_org_unit_name',
  'manager_name',
  'worker_type',
  'status',
  'start_date',
  'end_date',
  'location',
] as const;
export type PeopleSortField = (typeof PEOPLE_SORT_FIELDS)[number];

export const PEOPLE_LIST_COLUMNS =
  'id,employee_number,display_name,given_name,family_name,email,job_title,worker_type,contractor_company,location,country_code,start_date,end_date,status,primary_org_unit_id,primary_org_unit_name,primary_org_unit_code,manager_id,manager_name,direct_report_count,avatar_url,out_of_office';

export type PersonListRow = Pick<
  Person,
  | 'id'
  | 'employee_number'
  | 'display_name'
  | 'given_name'
  | 'family_name'
  | 'email'
  | 'job_title'
  | 'worker_type'
  | 'contractor_company'
  | 'location'
  | 'country_code'
  | 'start_date'
  | 'end_date'
  | 'status'
  | 'out_of_office'
  | 'primary_org_unit_id'
  | 'primary_org_unit_name'
  | 'primary_org_unit_code'
  | 'manager_id'
  | 'manager_name'
  | 'direct_report_count'
  | 'avatar_url'
>;

export const DEFAULT_PAGE_SIZE = 25;

/** PostgREST params for a filter set (shared by the table and the CSV export). */
export async function peopleParams(qc: QueryClient, f: PeopleFilters): Promise<Record<string, RestParam | RestParam[]>> {
  const params: Record<string, RestParam | RestParam[]> = { select: PEOPLE_LIST_COLUMNS };
  const q = f.q?.trim();
  if (q) {
    const v = pgQuote(`*${q}*`);
    params.or = `(display_name.ilike.${v},email.ilike.${v},job_title.ilike.${v},employee_number.ilike.${v},location.ilike.${v},contractor_company.ilike.${v})`;
  }
  const status = f.status ?? 'current';
  if (status === 'current') params.status = 'in.(preboarding,active,leaving)';
  else if (status !== 'all') params.status = `eq.${status}`;
  if (f.workerType?.length) params.worker_type = inList(f.workerType);
  if (f.location?.length) params.location = inList(f.location);
  if (f.orgUnit) {
    const ids =
      f.sub === false
        ? [f.orgUnit]
        : (await qc.ensureQueryData({ queryKey: qk.orgUnits.descendants(f.orgUnit), queryFn: () => fetchDescendants(f.orgUnit!) })).map(
            (d) => d.id,
          );
    // people with a membership (current or upcoming) in the unit or its subtree
    params.select = `${PEOPLE_LIST_COLUMNS},m:memberships!inner()`;
    params['m.org_unit_id'] = inList(ids);
    if (status !== 'left' && status !== 'all') params['m.or'] = `(valid_to.is.null,valid_to.gte.${isoDate()})`;
  }
  const dir = f.desc ? 'desc' : 'asc';
  const sort = f.sort ?? 'display_name';
  params.order = `${sort}.${dir}.nullslast,id.asc`;
  return params;
}

export function usePeopleList(f: PeopleFilters) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.people.list(f),
    queryFn: async ({ signal }) => {
      const pageSize = f.pageSize ?? DEFAULT_PAGE_SIZE;
      const page = f.page ?? 1;
      const params = await peopleParams(qc, f);
      return rest<PersonListRow[]>('people', { params: { ...params, limit: pageSize, offset: (page - 1) * pageSize }, count: true, signal });
    },
    placeholderData: keepPreviousData,
  });
}

export async function fetchPeopleExport(qc: QueryClient, f: PeopleFilters): Promise<PersonListRow[]> {
  return restAll<PersonListRow>('people', await peopleParams(qc, f));
}

export function usePerson(id: string) {
  return useQuery({
    queryKey: qk.people.detail(id),
    queryFn: async ({ signal }) => {
      const { data } = await rest<Person[]>('people', { params: { id: `eq.${id}`, limit: 1 }, signal });
      return data[0] ?? null;
    },
    enabled: Boolean(id),
  });
}

export interface PeopleKpis {
  active: number;
  contractors: number;
  preboarding: number;
  leaving: number;
  alumni: number;
}

export function usePeopleKpis() {
  return useQuery({
    queryKey: qk.people.kpis,
    queryFn: async ({ signal }): Promise<PeopleKpis> => {
      const [active, contractors, preboarding, leaving, alumni] = await Promise.all([
        restCount('people', { status: 'in.(active,leaving)' }, signal),
        restCount('people', { status: 'in.(active,leaving)', worker_type: 'eq.contractor' }, signal),
        restCount('people', { status: 'eq.preboarding' }, signal),
        restCount('people', { status: 'eq.leaving' }, signal),
        restCount('people', { status: 'eq.left' }, signal),
      ]);
      return { active, contractors, preboarding, leaving, alumni };
    },
    staleTime: 60_000,
  });
}

export function useLocations() {
  return useQuery({
    queryKey: qk.people.locations,
    queryFn: async ({ signal }) => {
      const rows = await restAll<{ location: string | null }>('people', { select: 'location', location: 'not.is.null' }, signal);
      const counts = new Map<string, number>();
      for (const r of rows) if (r.location) counts.set(r.location, (counts.get(r.location) ?? 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([location, count]) => ({ location, count }));
    },
    staleTime: 10 * 60_000,
  });
}

export interface CountryCount {
  /** ISO 3166-1 alpha-2 */
  country: string;
  count: number;
  locations: Array<[location: string, count: number]>;
}

/** Everyone matching the filters (all pages), counted per country and location. */
export function usePeopleByCountry(f: PeopleFilters) {
  const qc = useQueryClient();
  const filters: PeopleFilters = { ...f, sort: undefined, desc: undefined, page: undefined, pageSize: undefined };
  return useQuery({
    queryKey: qk.people.byCountry(filters),
    queryFn: async ({ signal }) => {
      const params = await peopleParams(qc, filters);
      params.select = String(params.select).replace(PEOPLE_LIST_COLUMNS, 'country_code,location');
      const rows = await restAll<Pick<Person, 'country_code' | 'location'>>('people', params, signal);
      const byCountry = new Map<string, Map<string, number>>();
      for (const r of rows) {
        if (!r.country_code) continue;
        const locations = byCountry.get(r.country_code) ?? new Map<string, number>();
        const location = r.location ?? tr('No location');
        byCountry.set(r.country_code, locations.set(location, (locations.get(location) ?? 0) + 1));
      }
      const countries: CountryCount[] = [...byCountry].map(([country, locations]) => ({
        country,
        count: [...locations.values()].reduce((a, b) => a + b, 0),
        locations: [...locations].sort((a, b) => b[1] - a[1]),
      }));
      const byLocation = new Map<string, number>();
      for (const r of rows) if (r.location) byLocation.set(r.location, (byLocation.get(r.location) ?? 0) + 1);
      return { total: rows.length, countries, locations: [...byLocation] };
    },
    placeholderData: keepPreviousData,
  });
}

export interface NewPerson {
  person: Pick<Person, 'given_name' | 'family_name' | 'email' | 'employee_number' | 'worker_type' | 'start_date' | 'country_code'> & {
    job_title?: string;
    contractor_company?: string;
    location?: string;
  };
  org_unit_id?: string;
  manager_id?: string;
}

/** Resolves to the id of the new person, who then appears in many lists and counts. */
export function useAddPerson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: NewPerson) => (await rest<string>('rpc/add_person', { method: 'POST', body })).data,
    onSuccess: () => void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'auth' }),
  });
}

/** id → display name for people referenced in history entries etc. */
export function usePeopleNames(ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: qk.people.names(sorted),
    enabled: sorted.length > 0,
    queryFn: async ({ signal }) => {
      const out = new Map<string, string>();
      for (let i = 0; i < sorted.length; i += 100) {
        const chunk = sorted.slice(i, i + 100);
        const { data } = await rest<Array<{ id: string; display_name: string }>>('people', {
          params: { select: 'id,display_name', id: inList(chunk) },
          signal,
        });
        for (const p of data) out.set(p.id, p.display_name);
      }
      return out;
    },
    staleTime: 5 * 60_000,
  });
}
