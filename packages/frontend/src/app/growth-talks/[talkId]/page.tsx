import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CalendarOutlined,
  CheckCircleFilled,
  CheckCircleOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  EyeInvisibleOutlined,
  FileTextOutlined,
  LoadingOutlined,
  LockOutlined,
  MoreOutlined,
  RightOutlined,
  SettingOutlined,
  StopOutlined,
  SwapOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, App, Button, Card, Col, Dropdown, Row, Skeleton, Space, Tag, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import type { GrowthTalk, GrowthTalkTemplate, GrowthTalkTextField, GrowthTemplateSection } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { usePatchTalk, useSeries, useSeriesTalks, useTalk, useTalkActionItems, useTemplates } from '@/api/growth';
import { ActionItems } from '@/components/growth/ActionItems';
import { CompleteTalkModal } from '@/components/growth/CompleteTalkModal';
import { CadenceTag, MoodBadge, TalkStatusTag } from '@/components/growth/GrowthTags';
import { MoodPicker } from '@/components/growth/MoodPicker';
import { PrivateNotes } from '@/components/growth/PrivateNotes';
import { RescheduleDialog, type RescheduleTarget } from '@/components/growth/RescheduleDialog';
import { hasUnsavedChanges, SectionField, useSaveState } from '@/components/growth/SectionField';
import { SeriesDialog, type SeriesDialogTarget } from '@/components/growth/SeriesDialog';
import { PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, NotFound, QueryError } from '@/components/ui/states';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { canManageMeta, canWriteField, firstName, fmtTime, isContentOpen, moodMeta, possessive, RELATION_LABEL, relativeTalk, tzLabel } from '@/lib/growth';
import { growthTalkRoute } from '@/router';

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

const weekday = (ts: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date(ts));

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
      title: status === 'cancelled' ? 'Cancel this talk?' : 'Mark this talk as missed?',
      content: talk.series_id ? 'The next talk of the series is scheduled automatically; open action items carry over.' : undefined,
      okText: status === 'cancelled' ? 'Cancel talk' : 'Mark as missed',
      cancelText: 'Keep',
      okButtonProps: { danger: true },
      onOk: () =>
        patch
          .mutateAsync({ status })
          .then(() => message.success(status === 'cancelled' ? 'Talk cancelled' : 'Talk marked as missed'))
          .catch((e: Error) => message.error(e.message)),
    });

  const moreItems: MenuProps['items'] = [
    ...(talk.status === 'scheduled' && canManageMeta(rel)
      ? [
          { key: 'reschedule', icon: <CalendarOutlined />, label: 'Reschedule…' },
          { key: 'cancel', icon: <StopOutlined />, label: 'Cancel talk' },
          ...(new Date(talk.scheduled_at) < new Date() ? [{ key: 'missed', icon: <CloseCircleOutlined />, label: 'Mark as missed' }] : []),
        ]
      : []),
    ...(talk.series_id && canManageMeta(rel) ? [{ type: 'divider' as const }, { key: 'series', icon: <SettingOutlined />, label: 'Series settings…' }] : []),
  ];
  const onMore: MenuProps['onClick'] = ({ key }) => {
    if (key === 'reschedule')
      setReschedule({ talkId: talk.id, personName: talk.person_name, scheduledAt: talk.scheduled_at, durationMinutes: talk.duration_minutes });
    else if (key === 'cancel') setStatus('cancelled');
    else if (key === 'missed') setStatus('missed');
    else if (key === 'series') setSeriesTarget({ series: series.data ?? null, person: { id: talk.person_id, name: talk.person_name } });
  };

  const saveIndicator =
    save.errors > 0 ? (
      <span className="k-save is-error">
        <WarningOutlined /> Some changes are not saved
      </span>
    ) : save.pending > 0 ? (
      <span className="k-save is-saving">
        <LoadingOutlined /> Saving…
      </span>
    ) : open && (rel === 'person' || rel === 'host') ? (
      <span className="k-save is-saved">
        <CheckOutlined /> All changes saved
      </span>
    ) : null;

  return (
    <div className="k-page">
      <div className="k-breadcrumb">
        <Link to="/growth-talks" className="k-link-muted">
          Growth talks
        </Link>
        <RightOutlined className="k-breadcrumb-sep" />
        <span>{talk.person_name}</span>
        <RightOutlined className="k-breadcrumb-sep" />
        <span>{fmtDate(talk.scheduled_at)}</span>
      </div>

      <Card className="k-card k-talk-head">
        <div className="k-talk-head-inner">
          <div className="k-talk-pair" aria-label={`${talk.person_name} with ${talk.host_name}`}>
            <PersonAvatar name={talk.person_name} size={44} />
            <span className="k-talk-pair-link">
              <SwapOutlined />
            </span>
            <PersonAvatar name={talk.host_name} size={44} />
          </div>
          <div className="k-talk-head-main">
            <div className="k-talk-title-row">
              <h1 className="k-talk-title">{talk.title}</h1>
              <TalkStatusTag status={talk.status} overdue={talk.is_overdue} />
              <Tag variant="filled" color={rel === 'hr' ? 'gold' : 'geekblue'} style={{ marginInlineEnd: 0 }}>
                {RELATION_LABEL[rel]}
              </Tag>
            </div>
            <div className="k-talk-people">
              <PersonLink id={talk.person_id}>{talk.person_name}</PersonLink>
              {talk.person_job_title && <span className="k-muted"> · {talk.person_job_title}</span>}
              <span className="k-dot-sep">with</span>
              <PersonLink id={talk.host_id}>{talk.host_name}</PersonLink>
              <span className="k-muted"> (host)</span>
            </div>
            <div className="k-talk-meta">
              <span>
                <CalendarOutlined /> {weekday(talk.scheduled_at)}, <span className="k-tabular">{fmtDateTime(talk.scheduled_at)}</span>{' '}
                <span className="k-muted">{tzLabel()}</span>
                {talk.status === 'scheduled' && <span className="k-muted"> · {relativeTalk(talk.scheduled_at)}</span>}
              </span>
              <span>
                <ClockCircleOutlined /> {talk.duration_minutes} min
              </span>
              <CadenceTag cadence={talk.cadence} />
              <span>
                <FileTextOutlined /> {talk.template_name}
              </span>
            </div>
          </div>
          <div className="k-talk-actions">
            {saveIndicator}
            {talk.series_id && (
              <Space.Compact>
                <Tooltip title={prev ? `Previous talk · ${fmtDate(prev.scheduled_at)}  [` : 'No earlier talk in this series'}>
                  <Button
                    icon={<ArrowLeftOutlined />}
                    disabled={!prev}
                    aria-label="Previous talk in the series"
                    onClick={() => prev && void navigate({ to: '/growth-talks/$talkId', params: { talkId: prev.id } })}
                  />
                </Tooltip>
                <Tooltip title={next ? `Next talk · ${fmtDate(next.scheduled_at)}  ]` : 'No later talk in this series'}>
                  <Button
                    icon={<ArrowRightOutlined />}
                    disabled={!next}
                    aria-label="Next talk in the series"
                    onClick={() => next && void navigate({ to: '/growth-talks/$talkId', params: { talkId: next.id } })}
                  />
                </Tooltip>
              </Space.Compact>
            )}
            {isHost && talk.status === 'scheduled' && (
              <Button type="primary" icon={<CheckCircleOutlined />} onClick={() => setCompleting(true)}>
                Complete talk
              </Button>
            )}
            {moreItems.length > 0 && (
              <Dropdown menu={{ items: moreItems, onClick: onMore }} trigger={['click']}>
                <Button icon={<MoreOutlined />} aria-label="More actions" />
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
            <span>
              <b>{rel === 'hr' ? 'Read-only HR view.' : `You see this talk as ${possessive(firstName(talk.person_name))} manager.`}</b> Prep, notes, mood and
              action items are written by {firstName(talk.person_name)} and {firstName(talk.host_name)} — you can change scheduling only.
            </span>
          }
        />
      )}

      {talk.status !== 'scheduled' && <SummaryCard talk={talk} onAck={() => patch.mutate({ person_ack_at: new Date().toISOString() }, { onError: (e) => message.error(e.message) })} acking={patch.isPending} />}

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={17}>
          <Card className="k-card" title="Agenda" extra={template && <span className="k-muted">{template.sections.length} sections</span>} styles={{ body: { padding: 0 } }}>
            {templates.isPending ? (
              <div style={{ padding: 16 }}>
                <CardSkeleton rows={10} />
              </div>
            ) : !template ? (
              <Alert type="warning" showIcon title="Template not found" style={{ margin: 16 }} />
            ) : (
              <Agenda talk={talk} template={template} />
            )}
          </Card>
        </Col>
        <Col xs={24} xl={7}>
          <div className="k-stack k-talk-side">
            <Card className="k-card" title={rel === 'person' ? 'How is your energy?' : `${possessive(firstName(talk.person_name))} mood`}>
              {rel === 'person' ? (
                <>
                  <MoodPicker value={talk.mood} onChange={(v) => patch.mutate({ mood: v }, { onError: (e) => message.error(e.message) })} />
                  <div className="k-hint">Your self-rating for this talk, 1 = drained, 5 = great. Visible to {firstName(talk.host_name)}.</div>
                </>
              ) : talk.mood ? (
                <div className="k-mood-read">
                  <MoodPicker value={talk.mood} readOnly />
                  <div className="k-hint">
                    Rated {talk.mood}/5 · {moodMeta(talk.mood)?.label} by {firstName(talk.person_name)}
                  </div>
                </div>
              ) : (
                <div className="k-muted">Not rated yet — only {firstName(talk.person_name)} can rate it.</div>
              )}
            </Card>
            <Card className="k-card" title="Action items" extra={openItems > 0 && <span className="k-muted">{openItems} open</span>}>
              <ActionItems talk={talk} me={myId} />
            </Card>
            {rel !== 'hr' && (
              <Card
                className="k-card k-private-card"
                title={
                  <span>
                    <LockOutlined /> Private notes
                  </span>
                }
              >
                <PrivateNotes talkId={talk.id} />
              </Card>
            )}
            {talk.series_id && (
              <Card
                className="k-card"
                title="Series"
                extra={
                  canManageMeta(rel) && (
                    <Button
                      size="small"
                      type="text"
                      icon={<SettingOutlined />}
                      onClick={() => setSeriesTarget({ series: series.data ?? null, person: { id: talk.person_id, name: talk.person_name } })}
                    >
                      Settings
                    </Button>
                  )
                }
              >
                <SeriesPanel talk={talk} seriesActive={series.data?.active} rows={seriesTalks.data} currentIdx={idx} />
              </Card>
            )}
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
            message.success('Talk completed — this is the next one in the series');
            void navigate({ to: '/growth-talks/$talkId', params: { talkId: nextId } });
          } else message.success('Talk completed');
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
        title={talk.status === 'missed' ? 'This talk was missed' : 'This talk was cancelled'}
        description="Prep and notes are kept for reference. Open action items carried over to the next talk."
      />
    );
  return (
    <Card className="k-card k-summary">
      <div className="k-summary-head">
        <CheckCircleFilled className="k-summary-icon" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="k-summary-title">
            Summary <span className="k-muted">· completed {fmtDateTime(talk.completed_at)}</span>
          </div>
          <div className="k-summary-body">{talk.summary || <span className="k-muted">No summary was written.</span>}</div>
        </div>
        <div className="k-summary-ack">
          {talk.person_ack_at ? (
            <Tag color="green" variant="filled" icon={<CheckOutlined />} style={{ marginInlineEnd: 0 }}>
              Acknowledged {fmtDate(talk.person_ack_at)}
            </Tag>
          ) : talk.my_relation === 'person' && talk.summary ? (
            <Button type="primary" ghost icon={<CheckOutlined />} onClick={onAck} loading={acking}>
              Acknowledge summary
            </Button>
          ) : (
            <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
              Not acknowledged yet
            </Tag>
          )}
          <MoodBadge mood={talk.mood} />
        </div>
      </div>
    </Card>
  );
}

const COLS: GrowthTalkTextField[] = ['person_prep', 'host_prep', 'shared_notes'];

function Agenda({ talk, template }: { talk: GrowthTalk; template: GrowthTalkTemplate }) {
  const rel = talk.my_relation;
  const open = isContentOpen(talk);
  const before = new Date(talk.prep_shared_at).getTime() > Date.now();
  const p = firstName(talk.person_name);
  const h = firstName(talk.host_name);
  const owners = { person_prep: talk.person_name, host_prep: talk.host_name } as const;

  const colLabel = (f: GrowthTalkTextField) => (f === 'shared_notes' ? 'Shared notes' : `${possessive(f === 'person_prep' ? p : h)} prep`);
  const isAuthor = (f: GrowthTalkTextField) => (f === 'person_prep' ? rel === 'person' : f === 'host_prep' ? rel === 'host' : false);

  const legend = (
    <div className="k-agenda-legend">
      <span>
        <b>{possessive(p)} prep</b> and <b>{possessive(h)} prep</b> are private to their author until{' '}
        <span className="k-tabular">{fmtDateTime(talk.prep_shared_at)}</span> (3 days before the talk) — then both are visible to both.
      </span>
      <span>
        <b>Shared notes</b> are written together during the talk.
      </span>
      {open && (rel === 'person' || rel === 'host') && <span className="k-muted">Changes save automatically.</span>}
    </div>
  );

  return (
    <div className="k-agenda">
      {legend}
      {template.sections.map((s, i) => (
        <section key={s.key} className="k-sec" aria-labelledby={`sec-${s.key}`}>
          <div className="k-sec-head">
            <span className="k-sec-num">{i + 1}</span>
            <div className="k-sec-head-text">
              <div className="k-sec-title" id={`sec-${s.key}`}>
                {s.title}
                <OwnerTag s={s} person={p} host={h} />
              </div>
              {s.prompt && <div className="k-sec-prompt">{s.prompt}</div>}
            </div>
          </div>
          <div className={`k-sec-grid owner-${s.owner}`}>
            {COLS.map((f) => {
              const map = talk[f];
              const hidden = map === null;
              const author = isAuthor(f);
              const editable = open && canWriteField(rel, f);
              const owner = f === 'person_prep' || f === 'host_prep' ? owners[f] : null;
              const reason = !open
                ? `This talk is ${talk.status} — notes are read-only`
                : f === 'shared_notes'
                  ? `Only ${p} and ${h} can write shared notes`
                  : `Only ${owner} can write this`;
              return (
                <SectionField
                  key={f}
                  talkId={talk.id}
                  field={f}
                  sectionKey={s.key}
                  label={colLabel(f)}
                  value={map?.[s.key] ?? null}
                  hidden={hidden}
                  hiddenHint={
                    <>
                      Visible to you from <span className="k-tabular">{fmtDate(talk.prep_shared_at)}</span>
                    </>
                  }
                  editable={editable}
                  readOnlyReason={reason}
                  primary={(s.owner === 'person' && f === 'person_prep') || (s.owner === 'host' && f === 'host_prep') || (s.owner === 'shared' && f === 'shared_notes')}
                  labelHint={
                    author && before ? (
                      <Tooltip title={`Hidden from ${f === 'person_prep' ? h : p} until ${fmtDateTime(talk.prep_shared_at)}`}>
                        <span className="k-cell-private">
                          <EyeInvisibleOutlined /> only you until {fmtDate(talk.prep_shared_at)}
                        </span>
                      </Tooltip>
                    ) : undefined
                  }
                  placeholder={
                    f === 'shared_notes'
                      ? 'Notes you take together…'
                      : s.owner === (f === 'person_prep' ? 'person' : 'host')
                        ? 'Prepare your thoughts…'
                        : 'Optional'
                  }
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function OwnerTag({ s, person, host }: { s: GrowthTemplateSection; person: string; host: string }) {
  const label = s.owner === 'shared' ? 'Together' : `${s.owner === 'person' ? person : host} prepares`;
  return (
    <Tag variant="filled" color={s.owner === 'person' ? 'blue' : s.owner === 'host' ? 'purple' : 'cyan'} className="k-owner-tag">
      {label}
    </Tag>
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
        <span className="k-muted">{rows.length} talks</span>
        {seriesActive === false && (
          <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
            Inactive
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
      <div className="k-hint">
        Press <kbd className="k-kbd">[</kbd> / <kbd className="k-kbd">]</kbd> for the previous / next talk.
      </div>
    </div>
  );
}
