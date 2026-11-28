import { ArrowRightOutlined, CalendarOutlined, CheckSquareOutlined, EditOutlined, EyeOutlined, RetweetOutlined, UserOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Checkbox, Col, Progress, Row, Segmented, Tag, Tooltip } from 'antd';
import { useMemo, useState } from 'react';
import type { GrowthActionItem, GrowthTalk, GrowthTalkTemplate } from '@kollege/shared';
import { useHostedUpcoming, useMyActionItems, useMyTalks, useTalk, useTemplates, useToggleActionItem, type TalkListRow } from '@/api/growth';
import { MoodTrendChart } from '@/components/charts/MoodTrendChart';
import { CadenceTag, MoodBadge, TalkStatusTag } from '@/components/growth/GrowthTags';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, isoDate } from '@/lib/format';
import { countdown, dayDiff, firstName, fmtTime, relativeTalk, tzLabel } from '@/lib/growth';

const weekday = (ts: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short' }).format(new Date(ts));
const endTime = (ts: string, min: number) => fmtTime(new Date(new Date(ts).getTime() + min * 60_000).toISOString());

export function MyTalksTab({ personId }: { personId: string | null }) {
  const talks = useMyTalks(personId);
  const hosted = useHostedUpcoming(personId);
  const items = useMyActionItems(personId);

  const next = useMemo(
    () => [...(talks.data ?? [])].filter((t) => t.status === 'scheduled').sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0],
    [talks.data],
  );
  const past = useMemo(() => (talks.data ?? []).filter((t) => t.status !== 'scheduled'), [talks.data]);

  if (!personId) return <EmptyState title="No person record" description="Your account is not linked to a person, so you have no growth talks." />;

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={16}>
        <div className="k-stack">
          {talks.isPending ? (
            <Card className="k-card">
              <CardSkeleton rows={4} />
            </Card>
          ) : talks.isError ? (
            <Card className="k-card">
              <QueryError error={talks.error} onRetry={() => void talks.refetch()} />
            </Card>
          ) : next ? (
            <UpcomingCard talk={next} />
          ) : (
            <Card className="k-card">
              <EmptyState
                title="No upcoming growth talk"
                description={past.length ? 'Your series has no scheduled talk right now — ask your manager to schedule the next one.' : 'Your manager starts a growth talk series with you — the first talk then appears here.'}
              />
            </Card>
          )}
          <Card className="k-card" title="History" extra={past.length > 0 && <span className="k-muted">{past.length} talks</span>}>
            {talks.isPending ? <CardSkeleton rows={6} /> : talks.isError ? null : past.length === 0 ? <EmptyState title="No past talks yet" /> : <History talks={past} />}
          </Card>
        </div>
      </Col>
      <Col xs={24} xl={8}>
        <div className="k-stack">
          {(hosted.data?.length ?? 0) > 0 && <HostedCard talks={hosted.data!} />}
          <Card className="k-card" title="My open action items" extra={items.data && items.data.length > 0 && <span className="k-muted">{items.data.length}</span>}>
            {items.isPending ? (
              <CardSkeleton rows={3} />
            ) : items.isError ? (
              <QueryError error={items.error} compact onRetry={() => void items.refetch()} />
            ) : items.data.length === 0 ? (
              <EmptyState title="Nothing open" description="Action items you own show up here." />
            ) : (
              <MyItems items={items.data} />
            )}
          </Card>
          {past.filter((t) => t.mood != null).length >= 2 && (
            <Card className="k-card" title="Your mood over time" extra={<span className="k-muted">1–5, self-rated</span>}>
              <MoodTrendChart points={past.filter((t) => t.mood != null).map((t) => ({ date: t.scheduled_at.slice(0, 10), mood: t.mood! })).reverse()} />
            </Card>
          )}
        </div>
      </Col>
    </Row>
  );
}

function prepProgress(talk: GrowthTalk | null | undefined, tpl: GrowthTalkTemplate | undefined) {
  if (!talk || !tpl) return null;
  const mine = tpl.sections.filter((s) => s.owner === 'person');
  const done = mine.filter((s) => (talk.person_prep?.[s.key] ?? '').trim()).length;
  return { done, total: mine.length };
}

function UpcomingCard({ talk: row }: { talk: TalkListRow }) {
  const navigate = useNavigate();
  const talk = useTalk(row.id);
  const templates = useTemplates();
  const tpl = templates.data?.find((t) => t.id === row.template_id);
  const prep = prepProgress(talk.data, tpl);
  const cd = countdown(row.scheduled_at);
  const today = dayDiff(row.scheduled_at) === 0;
  const shared = new Date(row.prep_shared_at).getTime() <= Date.now();
  const go = () => navigate({ to: '/growth-talks/$talkId', params: { talkId: row.id } });
  const started = (prep?.done ?? 0) > 0;

  return (
    <Card className={`k-card k-next${row.is_overdue ? ' is-overdue' : ''}`}>
      <div className="k-next-inner">
        <div className="k-next-count" aria-label={`${cd.past ? 'Was due' : 'Starts in'} ${cd.value} ${cd.unit}`}>
          <span className="k-next-count-label">{row.is_overdue || cd.past ? 'Overdue by' : today ? 'Today in' : 'In'}</span>
          <span className="k-next-count-value">{cd.value}</span>
          <span className="k-next-count-unit">{cd.unit}</span>
        </div>
        <div className="k-next-main">
          <div className="k-next-eyebrow">Your next growth talk</div>
          <Link to="/growth-talks/$talkId" params={{ talkId: row.id }} className="k-next-title">
            {row.title}
          </Link>
          <div className="k-next-meta">
            <span>
              <CalendarOutlined /> {weekday(row.scheduled_at)} {fmtDate(row.scheduled_at)} · {fmtTime(row.scheduled_at)}–{endTime(row.scheduled_at, row.duration_minutes)}{' '}
              <span className="k-muted">{tzLabel()}</span>
            </span>
            <span className="k-next-host">
              <PersonAvatar name={row.host_name} size={20} /> with {row.host_name}
            </span>
            <CadenceTag cadence={row.cadence} />
            {row.is_overdue && <TalkStatusTag status="scheduled" overdue />}
          </div>
          <div className="k-next-prep">
            <div className="k-next-prep-row">
              <span className="k-next-prep-label">Your prep</span>
              {prep ? (
                <span className="k-tabular">
                  {prep.done} of {prep.total} sections
                </span>
              ) : (
                <span className="k-muted">…</span>
              )}
            </div>
            <Progress percent={prep ? Math.round((prep.done / Math.max(1, prep.total)) * 100) : 0} showInfo={false} size="small" strokeColor="var(--k-primary)" />
            <div className="k-next-prep-hint">
              <EyeOutlined />{' '}
              {shared
                ? `Both preps are visible to you and ${firstName(row.host_name)} now.`
                : `Only you see your prep until ${fmtDate(row.prep_shared_at)} — then ${firstName(row.host_name)} sees it (and you see theirs).`}
            </div>
          </div>
        </div>
        <div className="k-next-cta">
          <Button type="primary" size="large" icon={<EditOutlined />} onClick={go}>
            {started ? 'Continue prep' : 'Start prep'}
          </Button>
          {row.open_action_items > 0 && (
            <span className="k-muted">
              <CheckSquareOutlined /> {row.open_action_items} open action item{row.open_action_items === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

function History({ talks }: { talks: TalkListRow[] }) {
  const [filter, setFilter] = useState<'all' | 'completed'>('all');
  const [expanded, setExpanded] = useState(false);
  const filtered = filter === 'all' ? talks : talks.filter((t) => t.status === 'completed');
  const shown = expanded ? filtered : filtered.slice(0, 5);
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <Segmented
          size="small"
          value={filter}
          onChange={(v) => setFilter(v as 'all' | 'completed')}
          options={[
            { value: 'all', label: 'All' },
            { value: 'completed', label: 'Completed' },
          ]}
        />
      </div>
      <ol className="k-tl">
        {shown.map((t) => (
          <li key={t.id} className={`k-tl-item is-${t.status}`}>
            <span className="k-tl-dot" />
            <Link to="/growth-talks/$talkId" params={{ talkId: t.id }} className="k-tl-card">
              <div className="k-tl-head">
                <span className="k-tl-date k-tabular">{fmtDate(t.scheduled_at)}</span>
                <span className="k-tl-title">{t.title}</span>
                <TalkStatusTag status={t.status} />
                <span style={{ flex: 1 }} />
                <MoodBadge mood={t.mood} />
              </div>
              <div className="k-tl-meta">
                <span>
                  <UserOutlined /> {t.host_name}
                </span>
                {t.template_name !== t.title && <span>{t.template_name}</span>}
                {t.open_action_items > 0 && (
                  <span>
                    <CheckSquareOutlined /> {t.open_action_items} open
                  </span>
                )}
                {t.status === 'completed' && !t.person_ack_at && t.summary && (
                  <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>
                    Summary to acknowledge
                  </Tag>
                )}
              </div>
              {t.summary && <div className="k-tl-summary">{t.summary}</div>}
            </Link>
          </li>
        ))}
      </ol>
      {filtered.length > shown.length && (
        <Button type="link" onClick={() => setExpanded(true)} style={{ paddingLeft: 24 }}>
          Show all {filtered.length} talks
        </Button>
      )}
    </>
  );
}

function HostedCard({ talks }: { talks: TalkListRow[] }) {
  return (
    <Card className="k-card" title="Talks you host" extra={<span className="k-muted">next 14 days</span>} styles={{ body: { padding: '6px 8px' } }}>
      <div className="k-hosted">
        {talks.map((t) => {
          const today = dayDiff(t.scheduled_at) === 0;
          return (
            <Link key={t.id} to="/growth-talks/$talkId" params={{ talkId: t.id }} className="k-hosted-row">
              <PersonAvatar name={t.person_name} size={30} />
              <div className="k-hosted-text">
                <span className="k-hosted-name">{t.person_name}</span>
                <span className="k-muted k-ellipsis">
                  {fmtDate(t.scheduled_at)} {fmtTime(t.scheduled_at)} · {t.title}
                </span>
              </div>
              {t.is_overdue ? (
                <TalkStatusTag status="scheduled" overdue />
              ) : today ? (
                <Tag color="blue" variant="filled" style={{ marginInlineEnd: 0 }}>
                  Today {fmtTime(t.scheduled_at)}
                </Tag>
              ) : (
                <span className="k-muted k-tabular" style={{ whiteSpace: 'nowrap' }}>
                  {relativeTalk(t.scheduled_at)}
                </span>
              )}
              <ArrowRightOutlined className="k-hosted-arrow" />
            </Link>
          );
        })}
      </div>
    </Card>
  );
}

function MyItems({ items }: { items: GrowthActionItem[] }) {
  const toggle = useToggleActionItem();
  const { message } = App.useApp();
  const [done, setDone] = useState<Set<string>>(new Set());
  return (
    <ul className="k-item-list is-compact">
      {items.map((i) => {
        const checked = done.has(i.id);
        const late = i.due_date && i.due_date < isoDate();
        return (
          <li key={i.id} className={`k-item${checked ? ' is-done' : ''}`}>
            <Checkbox
              checked={checked}
              onChange={(e) => {
                const status = e.target.checked ? 'done' : 'open';
                setDone((s) => {
                  const n = new Set(s);
                  if (e.target.checked) n.add(i.id);
                  else n.delete(i.id);
                  return n;
                });
                toggle.mutate({ id: i.id, status }, { onError: (err) => message.error(err.message) });
              }}
              aria-label={`Mark “${i.title}” as done`}
            />
            <div className="k-item-main">
              <div className="k-item-title">{i.title}</div>
              <div className="k-item-meta">
                {i.due_date && <span className={`k-item-due${late ? ' is-late' : ''}`}>Due {fmtDate(i.due_date)}</span>}
                <Link to="/growth-talks/$talkId" params={{ talkId: i.talk_id }} className="k-link-muted">
                  Talk {fmtDate(i.talk_scheduled_at)}
                </Link>
                {i.carried_over_from_id && (
                  <Tooltip title="Carried over from an earlier talk">
                    <RetweetOutlined className="k-muted" />
                  </Tooltip>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
