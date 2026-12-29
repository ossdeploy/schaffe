import { SearchOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { Card, Input } from 'antd';
import { useMemo } from 'react';
import type { OrgUnit } from '@schaffe/shared';
import { useFeatures } from '@/api/features';
import { useCareerLevels } from '@/api/jobTitles';
import { useOrgUnits } from '@/api/orgUnits';
import { useJobs, type Colleague } from '@/api/whoDoesWhat';
import { OrgUnitLink, PersonLink } from '@/components/ui/links';
import { Markdown } from '@/components/ui/Markdown';
import { PageHeader } from '@/components/ui/PageHeader';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { splitTitle } from '@/lib/career-ladder';
import { isoDate } from '@/lib/format';
import { hasEnded } from '@/lib/org-tree';
import { findResponsible, type Described } from '@/lib/responsibility-search';
import { validateWhoDoesWhatSearch } from '@/lib/search-params';
import { whoDoesWhatRoute } from '@/router';

type Entry = Described & { key: string; unit?: OrgUnit; person?: Colleague; people?: Colleague[] };
const PEOPLE_SHOWN = 5;

/** Describe a problem, get the units and people whose responsibilities match. */
export default function WhoDoesWhatPage() {
  const { q = '' } = whoDoesWhatRoute.useSearch();
  const navigate = useNavigate();
  const units = useOrgUnits();
  const jobs = useJobs();
  const levels = useCareerLevels();
  const titlesOn = useFeatures()('job_titles');

  const entries = useMemo<Entry[]>(() => {
    if (!units.data || !jobs.data || !levels.data) return [];
    const { people, titles, descriptions } = jobs.data;
    const byId = new Map(people.map((p) => [p.id, p]));
    const described = new Map(titlesOn ? titles.map((t) => [t.name, t.description]) : []);
    // one result per job, with everybody on any career level
    const byJob = new Map<string, Colleague[]>();
    for (const p of people) {
      if (!p.job_title) continue;
      const { job } = splitTitle(p.job_title, levels.data);
      byJob.set(job, [...(byJob.get(job) ?? []), p]);
    }
    return [
      ...units.data
        .filter((u) => !hasEnded(u) && u.valid_from <= isoDate())
        .map((u) => ({ key: u.id, title: u.name, text: [u.purpose, u.description].filter(Boolean).join('\n\n'), unit: u })),
      ...[...byJob].map(([job, people]) => ({
        key: `job:${job}`,
        title: job,
        text: [...new Set([job, ...people.map((p) => p.job_title!)].map((t) => described.get(t)))].filter(Boolean).join('\n\n'),
        people,
      })),
      ...descriptions.flatMap((d) => {
        const person = byId.get(d.person_id);
        return person ? [{ key: person.id, title: person.job_title ?? '', text: String(d.value), person }] : [];
      }),
    ];
  }, [units.data, jobs.data, levels.data, titlesOn]);
  const found = useMemo(() => findResponsible(entries, q), [entries, q]);
  const failed = [units, jobs, levels].find((x) => x.isError);

  return (
    <div className="k-page">
      <PageHeader title="Who does what" subtitle="Find the right team or person for your question" />
      <Input
        size="large"
        allowClear
        autoFocus
        prefix={<SearchOutlined className="k-muted" />}
        placeholder="Describe your problem, e.g. a customer has a question about billing"
        aria-label="Describe your problem"
        value={q}
        onChange={(e) => void navigate({ to: '/who-does-what', search: validateWhoDoesWhatSearch({ q: e.target.value }), replace: true })}
      />
      {failed ? (
        <QueryError error={failed.error} onRetry={() => void failed.refetch()} />
      ) : !q.trim() ? null : units.isPending || jobs.isPending || levels.isPending ? (
        <CardSkeleton rows={6} />
      ) : found.length === 0 ? (
        <EmptyState title="Nobody found" description="Try other words. The search looks at job titles, job descriptions, and the purpose and description of org units." />
      ) : (
        found.map((e) => <Result key={e.key} e={e} />)
      )}
    </div>
  );
}

function Result({ e }: { e: Entry }) {
  return (
    <Card
      className="k-card"
      title={e.unit ? <OrgUnitLink id={e.unit.id}>{e.title}</OrgUnitLink> : e.person ? <PersonLink id={e.person.id}>{e.person.display_name}</PersonLink> : e.title}
      extra={<span className="k-muted">{e.unit ? 'Org unit' : e.person ? e.title : 'Job title'}</span>}
    >
      {e.text && <Markdown>{e.text}</Markdown>}
      {e.people && (
        <div className="k-who">
          {e.people.slice(0, PEOPLE_SHOWN).map((p) => (
            <span key={p.id}>
              <PersonLink id={p.id}>{p.display_name}</PersonLink> {p.primary_org_unit_name && <span className="k-muted">{p.primary_org_unit_name}</span>}
            </span>
          ))}
          {e.people.length > PEOPLE_SHOWN && (
            <Link to="/people" search={{ q: e.title }} className="k-link">
              All {e.people.length}
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
