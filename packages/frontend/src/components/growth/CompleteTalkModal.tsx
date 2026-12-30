/** Host: write the summary and complete the talk → the series' next talk is created; we navigate there. */
import { CheckCircleOutlined } from '@ant-design/icons';
import { Alert, Input, Modal } from 'antd';
import { useState } from 'react';
import type { GrowthTalk } from '@schaffe/shared';
import { useCompleteTalk } from '@/api/growth';
import { CADENCE_META, firstName } from '@/lib/growth';
import { tr } from '@/lib/i18n';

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
          {tr('Complete growth talk')}
        </span>
      }
      okText={tr('Complete talk')}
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
            {tr('Summarise the conversation for {person_name} — they can acknowledge it afterwards. Notes and prep are kept as they are.', { person_name: firstName(talk.person_name) })}
          </p>
          <Input.TextArea
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            autoSize={{ minRows: 5, maxRows: 14 }}
            placeholder={tr('Key topics, agreements and how it went…')}
            autoFocus
            aria-label={tr('Summary')}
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
                {tr('The next talk is scheduled automatically ({cadence}), and you will land on it.', { cadence: CADENCE_META[talk.cadence].label.toLowerCase() })}
              </li>
            )}
            {openItems > 0 && (
              <li>
                {openItems === 1 ? tr('1 open action item carries over to the next talk.') : tr('{openItems} open action items carry over to the next talk.', { openItems })}
              </li>
            )}
          </ul>
        </>
      )}
    </Modal>
  );
}
