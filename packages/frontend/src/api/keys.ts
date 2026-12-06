/** Query keys, organised per resource. Invalidate a whole resource via its `all` key. */
import type { PeopleFilters } from './people';

export const qk = {
  auth: {
    all: ['auth'] as const,
    config: ['auth', 'config'] as const,
    me: ['auth', 'me'] as const,
  },
  people: {
    all: ['people'] as const,
    list: (f: PeopleFilters) => ['people', 'list', f] as const,
    detail: (id: string) => ['people', 'detail', id] as const,
    kpis: ['people', 'kpis'] as const,
    locations: ['people', 'locations'] as const,
    names: (ids: string[]) => ['people', 'names', ids] as const,
  },
  orgUnits: {
    all: ['org-units'] as const,
    list: ['org-units', 'list'] as const,
    edges: ['org-units', 'edges'] as const,
    detail: (id: string) => ['org-units', 'detail', id] as const,
    descendants: (id: string) => ['org-units', 'descendants', id] as const,
    ancestors: (id: string) => ['org-units', 'ancestors', id] as const,
  },
  memberships: {
    all: ['memberships'] as const,
    byPerson: (id: string) => ['memberships', 'person', id] as const,
    byUnit: (id: string) => ['memberships', 'unit', id] as const,
  },
  reporting: {
    all: ['reporting'] as const,
    managers: (personId: string) => ['reporting', 'managers', personId] as const,
    reports: (personId: string) => ['reporting', 'reports', personId] as const,
    chain: (personId: string) => ['reporting', 'chain', personId] as const,
  },
  attributes: {
    all: ['attributes'] as const,
    byPerson: (id: string) => ['attributes', 'person', id] as const,
    definitions: ['attributes', 'definitions'] as const,
  },
  changeLog: {
    all: ['change-log'] as const,
    person: (id: string) => ['change-log', 'person', id] as const,
    orgUnit: (id: string) => ['change-log', 'org-unit', id] as const,
    feed: (area: string) => ['change-log', 'feed', area] as const,
  },
  headcount: {
    timeline: (months: number, orgUnitId: string | null) => ['headcount', months, orgUnitId] as const,
  },
  growth: {
    all: ['growth'] as const,
    badge: (personId: string) => ['growth', 'badge', personId] as const,
    myTalks: (personId: string) => ['growth', 'my-talks', personId] as const,
    hosted: (personId: string) => ['growth', 'hosted', personId] as const,
    myItems: (personId: string) => ['growth', 'my-items', personId] as const,
    talk: (id: string) => ['growth', 'talk', id] as const,
    seriesTalks: (seriesId: string) => ['growth', 'series-talks', seriesId] as const,
    series: (id: string) => ['growth', 'series', id] as const,
    personSeries: (personId: string) => ['growth', 'person-series', personId] as const,
    personTalks: (personId: string) => ['growth', 'person-talks', personId] as const,
    items: (talkId: string) => ['growth', 'items', talkId] as const,
    itemSources: (ids: string[]) => ['growth', 'item-sources', ids] as const,
    notes: (talkId: string) => ['growth', 'notes', talkId] as const,
    templates: ['growth', 'templates'] as const,
    coverage: (orgUnitId: string | null) => ['growth', 'coverage', orgUnitId] as const,
    stats: (months: number, orgUnitId: string | null) => ['growth', 'stats', months, orgUnitId] as const,
  },
  search: (q: string) => ['search', q] as const,
};
