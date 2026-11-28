/** Profile card — rendered only if RLS lets the viewer see any series or talk of the person. */
import { ArrowRightOutlined, MessageOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import { Card, Descriptions } from 'antd';
import { usePersonSeries, usePersonTalks } from '@/api/growth';
import { PersonLink } from '@/components/ui/links';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { relativeTalk } from '@/lib/growth';
import { CadenceTag, MoodBadge, TalkStatusTag } from './GrowthTags';

export function GrowthProfileCard({ personId }: { personId: string }) {
  const series = usePersonSeries(personId);
  const talks = usePersonTalks(personId);
  if (series.isPending || talks.isPending || series.isError || talks.isError) return null;
  const all = talks.data;
  if (all.length === 0 && series.data.length === 0) return null;

  const active = series.data.filter((s) => s.active);
  const next = [...all].filter((t) => t.status === 'scheduled').sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0];
  const last = all.find((t) => t.status === 'completed');
  const main = active[0];
  const target = next ?? all[0];

  return (
    <Card
      className="k-card"
      title={
        <span>
          <MessageOutlined style={{ marginRight: 8, color: 'var(--k-primary)' }} />
          Growth talks
        </span>
      }
      extra={
        target && (
          <Link to="/growth-talks/$talkId" params={{ talkId: target.id }} className="k-link">
            {next ? 'Open next talk' : 'Open latest'} <ArrowRightOutlined />
          </Link>
        )
      }
    >
      <Descriptions
        column={1}
        size="small"
        colon={false}
        className="k-desc"
        items={[
          {
            key: 'next',
            label: 'Next talk',
            children: next ? (
              <span className="k-inline-gap">
                <Link to="/growth-talks/$talkId" params={{ talkId: next.id }} className="k-link k-tabular">
                  {fmtDateTime(next.scheduled_at)}
                </Link>
                {next.is_overdue ? <TalkStatusTag status="scheduled" overdue /> : <span className="k-muted">{relativeTalk(next.scheduled_at)}</span>}
              </span>
            ) : (
              <span className="k-muted">None scheduled</span>
            ),
          },
          {
            key: 'last',
            label: 'Last talk',
            children: last ? (
              <span className="k-inline-gap">
                <Link to="/growth-talks/$talkId" params={{ talkId: last.id }} className="k-link-muted k-tabular">
                  {fmtDate(last.scheduled_at)}
                </Link>
                <MoodBadge mood={last.mood} />
              </span>
            ) : (
              <span className="k-muted">Never</span>
            ),
          },
          {
            key: 'cadence',
            label: 'Cadence',
            children: main ? <CadenceTag cadence={main.cadence} /> : <span className="k-muted">No active series</span>,
          },
          ...(main ? [{ key: 'host', label: 'Host', children: <PersonLink id={main.host_id}>{main.host_name}</PersonLink> }] : []),
          {
            key: 'count',
            label: 'Talks',
            children: (
              <span className="k-tabular">
                {all.filter((t) => t.status === 'completed').length} completed
                {all.some((t) => t.status === 'missed') && <span className="k-muted"> · {all.filter((t) => t.status === 'missed').length} missed</span>}
              </span>
            ),
          },
        ]}
      />
    </Card>
  );
}
