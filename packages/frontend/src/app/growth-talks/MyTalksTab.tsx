import { CheckSquareOutlined, UserOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import { Button, Card, Tag } from 'antd';
import { useMyTalks, type TalkListRow } from '@/api/growth';
import { TalkStatusTag } from '@/components/growth/GrowthTags';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, relativeDays } from '@/lib/format';
import { useUrlChoice } from '@/lib/url-state';
import { useDeadlines } from './useDeadlines';
import { tr } from '@/lib/i18n';

/** The next thing I have to do for my own talks; past talks on request. */
export function MyTalksTab({ personId }: { personId: string | null }) {
  const { deadlines, error, isPending, refetch } = useDeadlines(personId);
  const talks = useMyTalks(personId);
  const [history, setHistory] = useUrlChoice('history', [0, 1]);

  if (!personId) return <EmptyState title={tr('No person record')} description={tr('Your account is not linked to a person, so you have no growth talks.')} />;
  if (error || talks.isError) return <QueryError error={error ?? talks.error} onRetry={() => (error ? refetch() : void talks.refetch())} />;
  if (isPending || talks.isPending) return <CardSkeleton rows={4} />;

  const mine = new Set(talks.data.map((t) => t.id));
  const next = deadlines.find((d) => d.state !== 'done' && mine.has(d.talkId));
  const past = talks.data.filter((t) => t.status !== 'scheduled');
  return (
    <div className="k-stack">
      <Card className="k-card">
        {next ? (
          <div className="k-next">
            <div className="k-next-main">
              <span className="k-next-eyebrow">{tr('Next')}</span>
              <span className="k-next-title">{next.label}</span>
              <span className={next.state === 'overdue' ? 'k-due-state is-overdue' : 'k-muted'}>
                {next.state === 'overdue' ? tr('Overdue, was due') : next.kind === 'talk' ? tr('On') : tr('Due')} {fmtDate(next.day)} · {relativeDays(next.day)}
              </span>
            </div>
            <Link to="/growth-talks/$talkId" params={{ talkId: next.talkId }}>
              <Button type="primary">{tr('Open talk')}</Button>
            </Link>
          </div>
        ) : (
          <EmptyState title={tr('Nothing to do')} description={tr('You have no growth talk scheduled and nothing due.')} />
        )}
      </Card>
      {past.length > 0 && (
        <div>
          <Button type="link" aria-expanded={history === 1} onClick={() => setHistory(history ? 0 : 1)}>
            {history ? tr('Hide past talks') : tr('Show past talks ({count})', { count: past.length })}
          </Button>
        </div>
      )}
      {history === 1 && past.length > 0 && (
        <Card className="k-card">
          <History talks={past} />
        </Card>
      )}
    </div>
  );
}

function History({ talks }: { talks: TalkListRow[] }) {
  return (
    <ol className="k-tl">
      {talks.map((t) => (
        <li key={t.id} className={`k-tl-item is-${t.status}`}>
          <span className="k-tl-dot" />
          <Link to="/growth-talks/$talkId" params={{ talkId: t.id }} className="k-tl-card">
            <div className="k-tl-head">
              <span className="k-tl-date k-tabular">{fmtDate(t.scheduled_at)}</span>
              <span className="k-tl-title">{t.title}</span>
              <TalkStatusTag status={t.status} />
            </div>
            <div className="k-tl-meta">
              <span>
                <UserOutlined /> {t.host_name}
              </span>
              {t.template_name !== t.title && <span>{t.template_name}</span>}
              {t.open_action_items > 0 && (
                <span>
                  <CheckSquareOutlined />{' '}{tr('{open_action_items} open', { open_action_items: t.open_action_items })}
                </span>
              )}
              {t.status === 'completed' && !t.person_ack_at && t.summary && (
                <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0 }}>
                  {tr('Summary to acknowledge')}
                </Tag>
              )}
            </div>
            {t.summary && <div className="k-tl-summary">{t.summary}</div>}
          </Link>
        </li>
      ))}
    </ol>
  );
}
