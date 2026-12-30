import { Link } from '@tanstack/react-router';
import { App, Button, Card, Input } from 'antd';
import { useState } from 'react';
import type { Person } from '@schaffe/shared';
import { usePersonAttributes, useSaveJobDescription } from '@/api/attributes';
import { useMe } from '@/api/auth';
import { useFeatures } from '@/api/features';
import { useJobTitleDescription } from '@/api/jobTitles';
import { usePersonPositions } from '@/api/positions';
import { Markdown } from '@/components/ui/Markdown';
import { CardSkeleton, QueryError } from '@/components/ui/states';
import { fmtDate } from '@/lib/format';
import { tr, trParts } from '@/lib/i18n';

/** What the person does, and the job posting they were hired with. */
export function JobTab({ p }: { p: Person }) {
  const isOn = useFeatures();
  const positions = usePersonPositions(p.id, isOn('positions') === true);
  return (
    <div className="k-stack">
      <JobDescription p={p} />
      {positions.isError && <QueryError error={positions.error} onRetry={() => void positions.refetch()} compact />}
      {positions.data?.map((pos) => (
        <Card
          key={pos.id}
          className="k-card"
          title={tr('Job posting · {title}', { title: pos.title })}
          extra={
            <Link to="/positions/$positionId" params={{ positionId: pos.id }} className="k-link">
              {tr('Opened {opened_on}', { opened_on: fmtDate(pos.opened_on) })}
            </Link>
          }
        >
          {pos.description ? <Markdown>{pos.description}</Markdown> : <span className="k-muted">{tr('The posting has no text.')}</span>}
        </Card>
      ))}
    </div>
  );
}

function JobDescription({ p }: { p: Person }) {
  const isHr = useMe().data?.role === 'schaffe_hr';
  const isOn = useFeatures();
  const attrs = usePersonAttributes(p.id);
  const general = useJobTitleDescription(isOn('job_titles') ? p.job_title : null);
  const save = useSaveJobDescription(p.id);
  const { message } = App.useApp();
  const [draft, setDraft] = useState<string | null>(null);
  const own = attrs.data?.find((a) => a.attribute_key === 'job_description' && a.is_current);
  const text = own ? String(own.value) : null;

  if (attrs.isError) return <QueryError error={attrs.error} onRetry={() => void attrs.refetch()} />;
  return (
    <Card
      className="k-card"
      title={tr('Job description')}
      extra={
        isHr &&
        attrs.data &&
        draft === null && (
          <Button size="small" onClick={() => setDraft(text ?? '')}>
            {text ? tr('Edit') : tr('Add')}
          </Button>
        )
      }
    >
      {attrs.isPending ? (
        <CardSkeleton rows={4} />
      ) : draft !== null ? (
        <>
          <Input.TextArea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoSize={{ minRows: 8, maxRows: 24 }}
            autoFocus
            aria-label={tr('Job description')}
            placeholder={tr('## Tasks\n- …\n\n## Responsibilities\n- …')}
          />
          <div className="k-md-actions">
            <span className="k-muted">{tr('Markdown: ## heading, - list, **bold**')}</span>
            <Button onClick={() => setDraft(null)}>{tr('Cancel')}</Button>
            <Button
              type="primary"
              loading={save.isPending}
              onClick={() => save.mutate({ id: own?.id, text: draft.trim() }, { onSuccess: () => setDraft(null), onError: (e) => void message.error(e.message) })}
            >
              {tr('Save')}
            </Button>
          </div>
        </>
      ) : text ? (
        <Markdown>{text}</Markdown>
      ) : general ? (
        <>
          <p className="k-muted">{trParts('What the job title {job_title} entails for everyone who has it.', { job_title: p.job_title })}</p>
          <Markdown>{general}</Markdown>
        </>
      ) : (
        <span className="k-muted">{tr('Not described yet')}</span>
      )}
    </Card>
  );
}
