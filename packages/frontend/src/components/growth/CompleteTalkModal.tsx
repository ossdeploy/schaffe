/** Host: write the summary and complete the talk → the series' next talk is created; we navigate there. */
import { CheckCircleOutlined } from '@ant-design/icons';
import { Alert, Input, Modal } from 'antd';
import { useState } from 'react';
import type { GrowthTalk } from '@kollege/shared';
import { useCompleteTalk } from '@/api/growth';
import { CADENCE_META, firstName } from '@/lib/growth';

interface Props {
  talk: GrowthTalk | null;
  openItems: number;
  onClose: () => void;
  onCompleted: (nextTalkId: string | null) => void;
}

export function CompleteTalkModal({ talk, openItems, onClose, onCompleted }: Props) {
  const complete = useCompleteTalk();
  const [summary, setSummary] = useState(talk?.summary ?? '');
  const submit = () => {
    if (!talk) return;
    complete.mutate(
      { talkId: talk.id, summary: summary.trim() || null },
      {
        onSuccess: (next) => {
          onCompleted(next ?? null);
        },
      },
    );
  };
  return (
    <Modal
      open={Boolean(talk)}
      title={
        <span>
          <CheckCircleOutlined style={{ color: '#10b981', marginRight: 8 }} />
          Complete growth talk
        </span>
      }
      okText="Complete talk"
      onOk={submit}
      onCancel={onClose}
      confirmLoading={complete.isPending}
      destroyOnHidden
      width={560}
      afterOpenChange={(o) => o && setSummary(talk?.summary ?? '')}
    >
      {talk && (
        <>
          {complete.isError && <Alert type="error" showIcon title={complete.error.message} style={{ marginBottom: 12 }} />}
          <p className="k-muted" style={{ marginTop: 0 }}>
            Summarise the conversation for {firstName(talk.person_name)} — they can acknowledge it afterwards. Notes and prep are kept as they are.
          </p>
          <Input.TextArea
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            autoSize={{ minRows: 5, maxRows: 14 }}
            placeholder="Key topics, agreements and how it went…"
            autoFocus
            aria-label="Summary"
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
          />
          <ul className="k-complete-facts">
            {talk.cadence && talk.series_id && (
              <li>
                The next talk is scheduled automatically ({CADENCE_META[talk.cadence].label.toLowerCase()}), and you will land on it.
              </li>
            )}
            {openItems > 0 && (
              <li>
                {openItems} open action item{openItems === 1 ? '' : 's'} carr{openItems === 1 ? 'ies' : 'y'} over to the next talk.
              </li>
            )}
          </ul>
        </>
      )}
    </Modal>
  );
}
