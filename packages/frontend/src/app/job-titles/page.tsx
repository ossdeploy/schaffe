import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Form, Input, Modal } from 'antd';
import { useState, type CSSProperties } from 'react';
import { useMe } from '@/api/auth';
import { useCareerLevels, useJobTitles, useSaveCareerLevels, useSaveJobTitle, type JobTitleRow } from '@/api/jobTitles';
import { Markdown } from '@/components/ui/Markdown';
import { PageHeader } from '@/components/ui/PageHeader';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { groupByJob, splitTitle } from '@/lib/career-ladder';
import { validateJobTitlesSearch } from '@/lib/search-params';
import { jobTitlesRoute } from '@/router';

type Job = ReturnType<typeof groupByJob<JobTitleRow>>[number];
const jobText = (j: Job) => j.levels.find((l) => l.level === '')?.description ?? null;

/** Every job with its career levels, and what it entails. HR writes the descriptions and orders the levels. */
export default function JobTitlesPage() {
  const { q = '' } = jobTitlesRoute.useSearch();
  const navigate = useNavigate();
  const isHr = useMe().data?.role === 'schaffe_hr';
  const titles = useJobTitles();
  const levels = useCareerLevels();
  const [editing, setEditing] = useState<Job | 'new' | null>(null);
  const [ordering, setOrdering] = useState(false);
  const term = q.trim().toLowerCase();
  const rows = groupByJob(titles.data ?? [], levels.data ?? []).filter((j) => !term || j.levels.some((l) => `${l.name} ${l.description ?? ''}`.toLowerCase().includes(term)));
  const failed = [titles, levels].find((x) => x.isError);

  return (
    <div className="k-page">
      <PageHeader
        title="Job titles"
        subtitle="What each job entails, and its career levels from the lowest to the highest"
        extra={
          isHr && (
            <div className="k-inline-gap">
              <Button disabled={!levels.data} onClick={() => setOrdering(true)}>
                Career levels
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
                New job title
              </Button>
            </div>
          )
        }
      />
      <Input
        allowClear
        prefix={<SearchOutlined className="k-muted" />}
        placeholder="Search job titles…"
        aria-label="Search job titles"
        value={q}
        onChange={(e) => void navigate({ to: '/job-titles', search: validateJobTitlesSearch({ q: e.target.value }), replace: true })}
        style={{ width: 320, maxWidth: '100%' }}
      />
      {failed ? (
        <QueryError error={failed.error} onRetry={() => void failed.refetch()} />
      ) : titles.isPending || levels.isPending ? (
        <CardSkeleton rows={10} />
      ) : rows.length === 0 ? (
        <EmptyState title="No job titles match" />
      ) : (
        <ul className="k-jobs">
          {rows.map((j) => (
            <JobCard key={j.job} job={j} onEdit={isHr ? () => setEditing(j) : undefined} />
          ))}
        </ul>
      )}
      {editing === 'new' && <NewTitleDialog taken={titles.data?.map((t) => t.name) ?? []} onClose={() => setEditing(null)} />}
      {editing && editing !== 'new' && <JobDialog job={editing} onClose={() => setEditing(null)} />}
      {ordering && levels.data && <LevelsDialog saved={levels.data} titles={titles.data ?? []} onClose={() => setOrdering(false)} />}
    </div>
  );
}

function JobCard({ job: j, onEdit }: { job: Job; onEdit?: () => void }) {
  const text = jobText(j);
  const own = j.levels.filter((l) => l.level && l.description && l.description !== text);
  const people = j.levels.reduce((sum, l) => sum + l.people, 0);
  const only = j.levels.length === 1 ? j.levels[0]! : null;
  return (
    <li className="k-job">
      <div className="k-job-head">
        <h2>{j.job}</h2>
        {onEdit && <Button type="text" size="small" icon={<EditOutlined />} aria-label={`Edit ${j.job}`} onClick={onEdit} />}
      </div>
      {text ? <Markdown>{text}</Markdown> : own.length === 0 && <span className="k-muted">Not described yet</span>}
      {own.map((l) => (
        <div key={l.name} className="k-job-extra">
          <strong>{l.level}</strong>
          <Markdown>{l.description!}</Markdown>
        </div>
      ))}
      {only && !only.level ? (
        <div className="k-job-foot">
          {people > 0 ? (
            <Link to="/people" search={{ q: only.name }} className="k-link-muted">
              {people} {people === 1 ? 'person' : 'people'}
            </Link>
          ) : (
            <span className="k-muted">Nobody at the moment</span>
          )}
        </div>
      ) : (
        <ol className="k-job-foot k-job-levels" aria-label="Career levels, lowest first">
          {j.levels.map((l, i) => {
            const label = l.level || 'Regular';
            // the higher the level, the stronger the colour
            const style = { '--k-level': `${10 + Math.round((30 * i) / Math.max(1, j.levels.length - 1))}%` } as CSSProperties;
            return (
              <li key={l.name}>
                {l.people > 0 ? (
                  <Link to="/people" search={{ q: l.name }} className="k-level" style={style} title={l.name} aria-label={`${l.name}: ${l.people}`}>
                    {label} <b>{l.people}</b>
                  </Link>
                ) : (
                  <span className="k-level is-empty" title={`${l.name}: nobody at the moment`}>
                    {label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </li>
  );
}

function NewTitleDialog({ taken, onClose }: { taken: string[]; onClose: () => void }) {
  const [form] = Form.useForm<{ name: string; description: string }>();
  const save = useSaveJobTitle();
  const { message } = App.useApp();
  return (
    <Modal open title="New job title" okText="Save" onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: save.isPending }}>
      <Form
        form={form}
        layout="vertical"
        onFinish={(v) => save.mutate([{ name: v.name.trim(), description: v.description.trim() }], { onSuccess: onClose, onError: (e) => void message.error(e.message) })}
      >
        <Form.Item
          name="name"
          label="Job title"
          extra="With a career level in front, e.g. Senior, it is listed under its job."
          rules={[
            { required: true, whitespace: true, message: 'Enter the job title' },
            { validator: (_, v?: string) => (v && taken.includes(v.trim()) ? Promise.reject(new Error('This job title is already in the list')) : Promise.resolve()) },
          ]}
        >
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="description" label="What it entails" rules={[{ required: true, whitespace: true, message: 'Describe the job' }]}>
          <Input.TextArea autoSize={{ minRows: 4, maxRows: 16 }} placeholder="Tasks, responsibilities, what the job needs (Markdown)" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** The text of the job, and what is different on a level. */
function JobDialog({ job, onClose }: { job: Job; onClose: () => void }) {
  const [form] = Form.useForm<{ texts: string[] }>();
  const save = useSaveJobTitle();
  const { message } = App.useApp();
  const plain = job.levels.find((l) => l.level === '') ?? { name: job.job, description: null, people: 0, level: '' };
  const fields = [plain, ...job.levels.filter((l) => l.level)];
  return (
    <Modal open title={job.job} okText="Save" onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: save.isPending }}>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ texts: fields.map((f) => f.description ?? '') }}
        onFinish={({ texts }) =>
          save.mutate(
            fields.map((f, i) => ({ name: f.name, description: texts[i]!.trim(), before: f.description ?? '' })).filter((f) => f.description !== f.before),
            { onSuccess: onClose, onError: (e) => void message.error(e.message) },
          )
        }
      >
        {fields.map((f, i) => (
          <Form.Item key={f.name} name={['texts', i]} label={i === 0 ? 'What it entails, on every level' : `What is different: ${f.name} (optional)`}>
            <Input.TextArea autoSize={{ minRows: i === 0 ? 4 : 2, maxRows: 16 }} placeholder={i === 0 ? 'Tasks, responsibilities, what the job needs (Markdown)' : undefined} />
          </Form.Item>
        ))}
      </Form>
    </Modal>
  );
}

/** Order, add and remove the levels; '' is the plain title and stays. */
function LevelsDialog({ saved, titles, onClose }: { saved: string[]; titles: JobTitleRow[]; onClose: () => void }) {
  const [levels, setLevels] = useState(saved);
  const [name, setName] = useState('');
  const save = useSaveCareerLevels();
  const { message } = App.useApp();
  const inUse = (level: string) => titles.some((t) => splitTitle(t.name, levels).level === level);
  const swap = (i: number, k: number) => setLevels(levels.map((l, n) => (n === i ? levels[k]! : n === k ? levels[i]! : l)));
  const add = () => {
    const level = name.trim();
    if (!level || levels.some((l) => l.toLowerCase() === level.toLowerCase())) return;
    setLevels([...levels, level]);
    setName('');
  };
  return (
    <Modal
      open
      title="Career levels"
      okText="Save"
      onCancel={onClose}
      onOk={() => save.mutate(levels, { onSuccess: onClose, onError: (e) => void message.error(e.message) })}
      okButtonProps={{ loading: save.isPending }}
    >
      <p className="k-muted">From the lowest to the highest, for all jobs. A level is the word in front of a job title. Removing one does not change anybody’s title; it is then listed as a job of its own.</p>
      <ol className="k-ladder-edit">
        {levels.map((l, i) => {
          const label = l || 'Regular (the plain job title)';
          return (
            <li key={l}>
              <span>{label}</span>
              {l && inUse(l) && <span className="k-muted">in use</span>}
              <Button type="text" size="small" icon={<ArrowUpOutlined />} aria-label={`Move ${label} down the ladder`} disabled={i === 0} onClick={() => swap(i, i - 1)} />
              <Button type="text" size="small" icon={<ArrowDownOutlined />} aria-label={`Move ${label} up the ladder`} disabled={i === levels.length - 1} onClick={() => swap(i, i + 1)} />
              <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`Remove ${label}`} disabled={!l} onClick={() => setLevels(levels.filter((x) => x !== l))} />
            </li>
          );
        })}
      </ol>
      <div className="k-inline-gap">
        <Input value={name} onChange={(e) => setName(e.target.value)} onPressEnter={add} maxLength={50} placeholder="New level, e.g. Distinguished" aria-label="New career level" />
        <Button onClick={add} disabled={!name.trim()}>
          Add
        </Button>
      </div>
    </Modal>
  );
}
