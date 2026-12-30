/** Profile card — rendered only if RLS lets the viewer see any series or talk of the person. */
import { ArrowRightOutlined, MessageOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import { Card, Descriptions } from 'antd';
import { usePersonSeries, usePersonTalks } from '@/api/growth';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { relativeTalk } from '@/lib/growth';
import { TalkStatusTag } from './GrowthTags';
import { tr } from '@/lib/i18n';

export function GrowthProfileCard({ personId }: { personId: string }) {
  const series = usePersonSeries(personId);
  const talks = usePersonTalks(personId);
  if (series.isPending || talks.isPending || series.isError || talks.isError) return null;
  const all = talks.data;
  if (all.length === 0 && series.data.length === 0) return null;

  const next = [...all].filter((t) => t.status === 'scheduled').sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0];
  const last = all.find((t) => t.status === 'completed');
  const target = next ?? all[0];

  return (
    <Card
      className="k-card"
      title={
        <span>
          <MessageOutlined style={{ marginRight: 8, color: 'var(--k-primary)' }} />
          {tr('Growth talks')}
        </span>
      }
      extra={
        target && (
          <Link to="/growth-talks/$talkId" params={{ talkId: target.id }} className="k-link">
            {next ? tr('Open next talk') : tr('Open latest')} <ArrowRightOutlined />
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
            label: tr('Next talk'),
            children: next ? (
              <span className="k-inline-gap">
                <Link to="/growth-talks/$talkId" params={{ talkId: next.id }} className="k-link k-tabular">
                  {fmtDateTime(next.scheduled_at)}
                </Link>
                {next.is_overdue ? <TalkStatusTag status="scheduled" overdue /> : <span className="k-muted">{relativeTalk(next.scheduled_at)}</span>}
              </span>
            ) : (
              <span className="k-muted">{tr('None scheduled')}</span>
            ),
          },
          {
            key: 'last',
            label: tr('Last talk'),
            children: last ? (
              <span className="k-inline-gap">
                <Link to="/growth-talks/$talkId" params={{ talkId: last.id }} className="k-link-muted k-tabular">
                  {fmtDate(last.scheduled_at)}
                </Link>
              </span>
            ) : (
              <span className="k-muted">{tr('Never')}</span>
            ),
          },
        ]}
      />
    </Card>
  );
}
