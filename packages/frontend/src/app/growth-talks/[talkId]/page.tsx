import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  LoadingOutlined,
  LockOutlined,
  MoreOutlined,
  PlusOutlined,
  RightOutlined,
  SettingOutlined,
  StopOutlined,
  TeamOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, App, Button, Card, Col, Collapse, Dropdown, Row, Skeleton, Space, Tag, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import type { GrowthTalk, GrowthTalkTemplate, GrowthTalkTextField, GrowthTemplateSection } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { usePatchTalk, usePrivateNotes, useSeries, useSeriesTalks, useTalk, useTalkActionItems, useTemplates } from '@/api/growth';
import { ActionItems } from '@/components/growth/ActionItems';
import { CompleteTalkModal } from '@/components/growth/CompleteTalkModal';
import { CadenceTag, TalkStatusTag } from '@/components/growth/GrowthTags';
import { PrivateNotes } from '@/components/growth/PrivateNotes';
import { RescheduleDialog, type RescheduleTarget } from '@/components/growth/RescheduleDialog';
import { hasUnsavedChanges, SectionField, useSaveState } from '@/components/growth/SectionField';
import { SeriesDialog, type SeriesDialogTarget } from '@/components/growth/SeriesDialog';
import { PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { canManageMeta, canWriteField, dayDiff, firstName, fmtTime, isContentOpen, possessive, relativeTalk, SECTION_OWNER_FIELD, tzLabel } from '@/lib/growth';
import { growthTalkRoute } from '@/router';
import { lang, tr } from '@/lib/i18n';

export default function GrowthTalkPage() {
  const { talkId } = growthTalkRoute.useParams();
  const talk = useTalk(talkId);
  if (talk.isPending)
    return (
      <div className="k-page">
        <Card className="k-card">
          <Skeleton avatar={{ size: 48 }} active paragraph={{ rows: 2 }} />
        </Card>
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={17}>
            <Card className="k-card">
              <CardSkeleton rows={12} />
            </Card>
          </Col>
          <Col xs={24} xl={7}>
            <Card className="k-card">
              <CardSkeleton rows={6} />
            </Card>
          </Col>
        </Row>
      </div>
    );
  if (talk.isError) return <QueryError error={talk.error} onRetry={() => void talk.refetch()} />;
  if (!talk.data)
    return (
      <div className="k-page">
        <NotFound what="Growth talk" />
      </div>
    );
  return <Workspace key={talkId} talk={talk.data} />;
}

const weekday = (ts: string) => new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(new Date(ts));

function Workspace({ talk }: { talk: GrowthTalk }) {
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const { data: me } = useMe();
  const myId = me?.personId ?? null;
  const templates = useTemplates();
  const template = templates.data?.find((t) => t.id === talk.template_id);
  const series = useSeries(talk.series_id);
  const seriesTalks = useSeriesTalks(talk.series_id);
  const items = useTalkActionItems(talk.id);
  const patch = usePatchTalk(talk.id);
  const save = useSaveState();
  const [completing, setCompleting] = useState(false);
  const [seriesTarget, setSeriesTarget] = useState<SeriesDialogTarget | null>(null);
  const [reschedule, setReschedule] = useState<RescheduleTarget | null>(null);

  const rel = talk.my_relation;
  const isHost = rel === 'host';
  const open = isContentOpen(talk);
  const openItems = (items.data ?? []).filter((i) => i.status === 'open').length;

  const idx = seriesTalks.data?.findIndex((t) => t.id === talk.id) ?? -1;
  const prev = idx > 0 ? seriesTalks.data![idx - 1] : undefined;
  const next = idx >= 0 ? seriesTalks.data![idx + 1] : undefined;

  // warn before leaving with unsaved text
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, []);

  // [ / ] → previous / next talk in the series
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '[' && prev) void navigate({ to: '/growth-talks/$talkId', params: { talkId: prev.id } });
      if (e.key === ']' && next) void navigate({ to: '/growth-talks/$talkId', params: { talkId: next.id } });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prev, next, navigate]);

  const setStatus = (status: 'cancelled' | 'missed') =>
    modal.confirm({
      title: status === 'cancelled' ? tr('Cancel this talk?') : tr('Mark this talk as missed?'),
      content: talk.series_id ? tr('The next talk of the series is scheduled automatically; open action items carry over.') : undefined,
      okText: status === 'cancelled' ? tr('Cancel talk') : tr('Mark as missed'),
      cancelText: tr('Keep'),
      okButtonProps: { danger: true },
      onOk: () =>
        patch
          .mutateAsync({ status })
          .then(() => message.success(status === 'cancelled' ? tr('Talk cancelled') : tr('Talk marked as missed')))
          .catch((e: Error) => message.error(e.message)),
    });

  const moreItems: MenuProps['items'] = [
    ...(talk.status === 'scheduled' && canManageMeta(rel)
      ? [
          { key: 'reschedule', icon: <CalendarOutlined />, label: tr('Reschedule…') },
          { key: 'cancel', icon: <StopOutlined />, label: tr('Cancel talk') },
          ...(new Date(talk.scheduled_at) < new Date() ? [{ key: 'missed', icon: <CloseCircleOutlined />, label: tr('Mark as missed') }] : []),
        ]
      : []),
    ...(talk.series_id && canManageMeta(rel) ? [{ type: 'divider' as const }, { key: 'series', icon: <SettingOutlined />, label: tr('Series settings…') }] : []),
  ];
  const onMore: MenuProps['onClick'] = ({ key }) => {
    if (key === 'reschedule')
      setReschedule({ talkId: talk.id, personName: talk.person_name, scheduledAt: talk.scheduled_at, durationMinutes: talk.duration_minutes });
    else if (key === 'cancel') setStatus('cancelled');
    else if (key === 'missed') setStatus('missed');
    else if (key === 'series') setSeriesTarget({ series: series.data ?? null, person: { id: talk.person_id, name: talk.person_name } });
  };

  const sidePanels = [
    ...(rel !== 'hr' ? [{ key: 'private', label: <PrivateNotesLabel talkId={talk.id} />, children: <PrivateNotes talkId={talk.id} /> }] : []),
    ...(talk.series_id
      ? [
          {
            key: 'series',
            label: tr('All talks in this series'),
            children: <SeriesPanel talk={talk} seriesActive={series.data?.active} rows={seriesTalks.data} currentIdx={idx} />,
          },
        ]
      : []),
  ];

  const saveIndicator =
    save.errors > 0 ? (
      <span className="k-save is-error">
        <WarningOutlined />{' '}{tr('Some changes are not saved')}
      </span>
    ) : save.pending > 0 ? (
      <span className="k-save is-saving">
        <LoadingOutlined />{' '}{tr('Saving…')}
      </span>
    ) : open && (rel === 'person' || rel === 'host') ? (
      <span className="k-save is-saved">
        <CheckOutlined />{' '}{tr('All changes saved')}
      </span>
    ) : null;

  return (
    <div className="k-page">
      <div className="k-breadcrumb">
        <Link to="/growth-talks" className="k-link-muted">
          {tr('Growth talks')}
        </Link>
        <RightOutlined className="k-breadcrumb-sep" />
        <span>{talk.person_name}</span>
        <RightOutlined className="k-breadcrumb-sep" />
        <span>{fmtDate(talk.scheduled_at)}</span>
      </div>

      <Card className="k-card k-talk-head">
        <div className="k-talk-head-inner">
          <PersonAvatar name={talk.person_name} size={44} />
          <div className="k-talk-head-main">
            <div className="k-talk-title-row">
              <h1 className="k-talk-title">{talk.title}</h1>
              <TalkStatusTag status={talk.status} overdue={talk.is_overdue} />
            </div>
            <div className="k-talk-people">
              <PersonLink id={talk.person_id}>{talk.person_name}</PersonLink>
              <span className="k-dot-sep">{tr('with')}</span>
              <PersonLink id={talk.host_id}>{talk.host_name}</PersonLink>
            </div>
            <div className="k-talk-meta">
              <span>
                <CalendarOutlined /> {weekday(talk.scheduled_at)}, <span className="k-tabular">{fmtDateTime(talk.scheduled_at)}</span>{' '}
                <span className="k-muted">{tzLabel()}</span>
                {talk.status === 'scheduled' && <span className="k-muted"> · {relativeTalk(talk.scheduled_at)}</span>}
              </span>
              <span>
                <ClockCircleOutlined />{' '}{tr('{duration_minutes} min', { duration_minutes: talk.duration_minutes })}
              </span>
            </div>
          </div>
          <div className="k-talk-actions">
            {saveIndicator}
            {talk.series_id && (
              <Space.Compact>
                <Tooltip title={prev ? tr('Previous talk · {scheduled_at}  [', { scheduled_at: fmtDate(prev.scheduled_at) }) : tr('No earlier talk in this series')}>
                  <Button
                    icon={<ArrowLeftOutlined />}
                    disabled={!prev}
                    aria-label={tr('Previous talk in the series')}
                    onClick={() => prev && void navigate({ to: '/growth-talks/$talkId', params: { talkId: prev.id } })}
                  />
                </Tooltip>
                <Tooltip title={next ? tr('Next talk · {scheduled_at}  ]', { scheduled_at: fmtDate(next.scheduled_at) }) : tr('No later talk in this series')}>
                  <Button
                    icon={<ArrowRightOutlined />}
                    disabled={!next}
                    aria-label={tr('Next talk in the series')}
                    onClick={() => next && void navigate({ to: '/growth-talks/$talkId', params: { talkId: next.id } })}
                  />
                </Tooltip>
              </Space.Compact>
            )}
            {isHost && talk.status === 'scheduled' && (
              <Button type="primary" icon={<CheckCircleOutlined />} onClick={() => setCompleting(true)}>
                {tr('Complete talk')}
              </Button>
            )}
            {moreItems.length > 0 && (
              <Dropdown menu={{ items: moreItems, onClick: onMore }} trigger={['click']}>
                <Button icon={<MoreOutlined />} aria-label={tr('More actions')} />
              </Dropdown>
            )}
          </div>
        </div>
      </Card>

      {(rel === 'hr' || rel === 'manager') && (
        <Alert
          type="info"
          showIcon
          icon={<LockOutlined />}
          title={
            <>
              {tr('Read-only: {person_name} and {host_name} write this talk. You can change its scheduling.', { person_name: firstName(talk.person_name), host_name: firstName(talk.host_name) })}
            </>
          }
        />
      )}

      {talk.status !== 'scheduled' && <SummaryCard talk={talk} onAck={() => patch.mutate({ person_ack_at: new Date().toISOString() }, { onError: (e) => message.error(e.message) })} acking={patch.isPending} />}

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={17}>
          <Card className="k-card" title={tr('Agenda')} styles={{ body: { padding: 0 } }}>
            {templates.isPending ? (
              <div style={{ padding: 16 }}>
                <CardSkeleton rows={10} />
              </div>
            ) : !template ? (
              <Alert type="warning" showIcon title={tr('Template not found')} style={{ margin: 16 }} />
            ) : (
              <Agenda talk={talk} template={template} />
            )}
          </Card>
        </Col>
        <Col xs={24} xl={7}>
          <div className="k-stack k-talk-side">
            <Card className="k-card" title={tr('Action items')} extra={openItems > 0 && <span className="k-muted">{tr('{openItems} open', { openItems })}</span>}>
              <ActionItems talk={talk} me={myId} />
            </Card>
            {sidePanels.length > 0 && <Collapse items={sidePanels} />}
          </div>
        </Col>
      </Row>

      <CompleteTalkModal
        talk={completing ? talk : null}
        openItems={openItems}
        onClose={() => setCompleting(false)}
        onCompleted={(nextId) => {
          setCompleting(false);
          if (nextId) {
            message.success(tr('Talk completed — this is the next one in the series'));
            void navigate({ to: '/growth-talks/$talkId', params: { talkId: nextId } });
          } else message.success(tr('Talk completed'));
        }}
      />
      <SeriesDialog target={seriesTarget} onClose={() => setSeriesTarget(null)} />
      <RescheduleDialog target={reschedule} onClose={() => setReschedule(null)} />
    </div>
  );
}

function SummaryCard({ talk, onAck, acking }: { talk: GrowthTalk; onAck: () => void; acking: boolean }) {
  if (talk.status !== 'completed')
    return (
      <Alert
        type={talk.status === 'missed' ? 'warning' : 'info'}
        showIcon
        title={talk.status === 'missed' ? tr('This talk was missed') : tr('This talk was cancelled')}
        description={tr('Prep and notes are kept for reference. Open action items carried over to the next talk.')}
      />
    );
  return (
    <Card className="k-card k-summary">
      <div className="k-summary-head">
        <CheckCircleFilled className="k-summary-icon" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="k-summary-title">
            {tr('Summary')}{' '}<span className="k-muted">{tr('· completed {completed_at}', { completed_at: fmtDateTime(talk.completed_at) })}</span>
          </div>
          <div className="k-summary-body">{talk.summary || <span className="k-muted">{tr('No summary was written.')}</span>}</div>
        </div>
        <div className="k-summary-ack">
          {talk.person_ack_at ? (
            <Tag color="green" variant="filled" icon={<CheckOutlined />} style={{ marginInlineEnd: 0 }}>
              {tr('Acknowledged {person_ack_at}', { person_ack_at: fmtDate(talk.person_ack_at) })}
            </Tag>
          ) : talk.my_relation === 'person' && talk.summary ? (
            <Button type="primary" ghost icon={<CheckOutlined />} onClick={onAck} loading={acking}>
              {tr('Acknowledge summary')}
            </Button>
          ) : (
            <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
              {tr('Not acknowledged yet')}
            </Tag>
          )}
        </div>
      </div>
    </Card>
  );
}

function PrivateNotesLabel({ talkId }: { talkId: string }) {
  const count = usePrivateNotes(talkId).data?.length ?? 0;
  return (
    <>
      <LockOutlined />{' '}{tr('My private notes')}{count > 0 && ` · ${count}`}
    </>
  );
}

const FIELDS: GrowthTalkTextField[] = ['person_prep', 'host_prep', 'shared_notes'];
const textOf = (talk: GrowthTalk, f: GrowthTalkTextField, key: string) => talk[f]?.[key]?.trim() ?? '';

function Agenda({ talk, template }: { talk: GrowthTalk; template: GrowthTalkTemplate }) {
  const rel = talk.my_relation;
  const writing = isContentOpen(talk) && (rel === 'person' || rel === 'host');
  const other = firstName(rel === 'person' ? talk.host_name : talk.person_name);
  const prepPrivate = new Date(talk.prep_shared_at).getTime() > Date.now();
  const prepHidden = talk.person_prep === null || talk.host_prep === null;

  // readers see what was written; the empty sections are only named at the end
  const empty = writing ? [] : template.sections.filter((s) => FIELDS.every((f) => !textOf(talk, f, s.key)));
  const shown = template.sections.filter((s) => !empty.includes(s));

  return (
    <div className="k-agenda">
      {writing && prepPrivate ? (
        <div className="k-agenda-legend">
          <LockOutlined />{' '}{tr('Only you see your prep until {prep_shared_at}. Then you and {other} see each other’s.', { prep_shared_at: fmtDate(talk.prep_shared_at), other })}
        </div>
      ) : (
        prepHidden && (
          <div className="k-agenda-legend">
            <LockOutlined />{' '}{tr('Prep is visible to you from {prep_shared_at}.', { prep_shared_at: fmtDate(talk.prep_shared_at) })}
          </div>
        )
      )}
      {shown.length === 0 && <EmptyState title={tr('Nothing written yet')} />}
      {shown.map((s) => (
        <AgendaSection key={s.key} talk={talk} section={s} writing={writing} />
      ))}
      {shown.length > 0 && empty.length > 0 && <div className="k-sec-rest">{tr('Nothing written for: {x}', { x: empty.map((s) => s.title).join(', ') })}</div>}
    </div>
  );
}

/** Shows what was written plus the one box I am expected to fill in; my other fields open on request. */
function AgendaSection({ talk, section: s, writing }: { talk: GrowthTalk; section: GrowthTemplateSection; writing: boolean }) {
  const rel = talk.my_relation;
  const canWrite = (f: GrowthTalkTextField) => writing && canWriteField(rel, f);
  const ownerField = SECTION_OWNER_FIELD[s.owner];
  const [opened, setOpened] = useState<GrowthTalkTextField[]>(() =>
    // from the day of the talk on, notes are taken together in every section
    dayDiff(talk.scheduled_at) <= 0 ? [ownerField, 'shared_notes'] : [ownerField],
  );
  const [added, setAdded] = useState<GrowthTalkTextField | null>(null);
  const open = (f: GrowthTalkTextField) => setOpened((o) => (o.includes(f) ? o : [...o, f]));

  const names = { person_prep: talk.person_name, host_prep: talk.host_name, shared_notes: null };
  const visible = FIELDS.filter((f) => textOf(talk, f, s.key) || (canWrite(f) && opened.includes(f)));
  const addable = FIELDS.filter((f) => canWrite(f) && !visible.includes(f));
  const preparedByOther = writing && s.owner !== 'shared' && !canWrite(ownerField);

  return (
    <section className="k-sec" aria-labelledby={`sec-${s.key}`}>
      <div className="k-sec-head">
        <div className="k-sec-head-text">
          <div className="k-sec-title" id={`sec-${s.key}`}>
            {s.title}
            {preparedByOther && <span className="k-sec-owner">{tr('{x} prepares this', { x: firstName(names[ownerField] ?? '') })}</span>}
          </div>
          {writing && s.prompt && <div className="k-sec-prompt">{s.prompt}</div>}
        </div>
      </div>
      <div className="k-sec-notes">
        {visible.map((f) => {
          const name = names[f];
          return (
            // focus keeps a box open while its text is deleted
            <div key={f} className="k-sec-note" onFocus={() => open(f)}>
              {name ? (
                <PersonAvatar name={name} size={24} />
              ) : (
                <span className="k-sec-shared-icon">
                  <TeamOutlined />
                </span>
              )}
              <SectionField
                talkId={talk.id}
                field={f}
                sectionKey={s.key}
                label={name ? tr('{name} prep', { name: possessive(firstName(name)) }) : tr('Shared notes')}
                value={talk[f]?.[s.key]}
                editable={canWrite(f)}
                placeholder={name ? tr('Prepare your thoughts…') : tr('Notes you take together…')}
                autoFocus={added === f}
              />
            </div>
          );
        })}
        {addable.length > 0 && (
          <div className="k-sec-add">
            {addable.map((f) => (
              <Button
                key={f}
                type="text"
                size="small"
                icon={<PlusOutlined />}
                onClick={() => {
                  setAdded(f);
                  open(f);
                }}
              >
                {names[f] ? tr('My prep') : tr('Shared notes')}
              </Button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function SeriesPanel({
  talk,
  seriesActive,
  rows,
  currentIdx,
}: {
  talk: GrowthTalk;
  seriesActive: boolean | undefined;
  rows: Array<{ id: string; scheduled_at: string; status: GrowthTalk['status']; is_overdue: boolean }> | undefined;
  currentIdx: number;
}) {
  const shown = useMemo(() => {
    if (!rows) return [];
    const start = Math.max(0, Math.min(currentIdx - 3, rows.length - 6));
    return rows.slice(start, start + 6);
  }, [rows, currentIdx]);
  if (!rows) return <CardSkeleton rows={3} />;
  return (
    <div className="k-series-panel">
      <div className="k-series-facts">
        <CadenceTag cadence={talk.cadence} />
        <span className="k-muted">{tr('{count} talks', { count: rows.length })}</span>
        {seriesActive === false && (
          <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
            {tr('Inactive')}
          </Tag>
        )}
      </div>
      <ol className="k-series-list">
        {shown.map((r) => (
          <li key={r.id} className={r.id === talk.id ? 'is-current' : ''}>
            {r.id === talk.id ? (
              <span className="k-series-row">
                <span className="k-tabular">{fmtDate(r.scheduled_at)}</span>
                <span className="k-muted">{fmtTime(r.scheduled_at)}</span>
                <span style={{ flex: 1 }} />
                <TalkStatusTag status={r.status} overdue={r.is_overdue} />
              </span>
            ) : (
              <Link to="/growth-talks/$talkId" params={{ talkId: r.id }} className="k-series-row">
                <span className="k-tabular">{fmtDate(r.scheduled_at)}</span>
                <span className="k-muted">{fmtTime(r.scheduled_at)}</span>
                <span style={{ flex: 1 }} />
                <TalkStatusTag status={r.status} overdue={r.is_overdue} />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
