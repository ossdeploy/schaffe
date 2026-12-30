import { Tag } from 'antd';
import type { JobAd, PositionStatus } from '@schaffe/shared';
import { POSITION_STATUS_META } from '@/lib/positions';
import { tr } from '@/lib/i18n';

export function PositionStatusTag({ status }: { status: PositionStatus }) {
  const meta = POSITION_STATUS_META[status];
  return (
    <Tag color={meta.color} variant="filled" style={{ marginInlineEnd: 0 }}>
      {meta.label}
    </Tag>
  );
}

/** Where it is published: "View on LinkedIn", or just the name while the link is missing. */
export function AdLinks({ ads, short }: { ads: JobAd[]; short?: boolean }) {
  if (!ads.length) return <span className="k-muted">—</span>;
  return (
    <span className="k-inline-gap" style={{ flexWrap: 'wrap' }}>
      {ads.map(({ board, url }) =>
        url ? (
          <a key={board} href={url} target="_blank" rel="noreferrer">
            {short ? board : tr('View on {board}', { board })}
          </a>
        ) : (
          <span key={board}>{board}</span>
        ),
      )}
    </span>
  );
}
