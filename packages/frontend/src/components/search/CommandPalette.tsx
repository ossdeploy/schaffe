import { AimOutlined, ApartmentOutlined, EnvironmentOutlined, BgColorsOutlined, EnterOutlined, FieldTimeOutlined, HistoryOutlined, IdcardOutlined, LoadingOutlined, MessageOutlined, QuestionCircleOutlined, ReadOutlined, SearchOutlined, SolutionOutlined, TeamOutlined, TrophyOutlined, UserOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { App, Modal } from 'antd';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { FeatureKey, OrgUnitKind, SearchResult } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useOrgUnitMap } from '@/api/orgUnits';
import { useFeatures } from '@/api/features';
import { findPersonTalk } from '@/api/growth';
import { useSearch } from '@/api/search';
import { useThemeMode } from '@/components/providers/theme-context';
import { KindIcon } from '@/components/ui/KindIcon';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { KIND_META } from '@/lib/colors';
import { fmtDate, isoDate } from '@/lib/format';
import { useDebounced } from '@/lib/useDebounced';

interface Item {
  id: string;
  group: 'Quick actions' | 'People' | 'Org units';
  title: string;
  subtitle?: string | null;
  icon: ReactNode;
  run: () => void;
  feature?: FeatureKey;
  /** secondary action (Shift+Enter or the inline button) */
  secondary?: { label: string; run: () => void };
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const debounced = useDebounced(q, 180);
  const search = useSearch(open ? debounced : '');
  const navigate = useNavigate();
  const { toggle, mode } = useThemeMode();
  const { data: me } = useMe();
  const isOn = useFeatures();
  const talksOn = isOn('growth_talks');
  const units = useOrgUnitMap();
  const listRef = useRef<HTMLDivElement | null>(null);
  const { message } = App.useApp();

  const close = () => {
    onClose();
    setQ('');
    setActive(0);
  };

  const allItems = useMemo<Item[]>(() => {
    const go = (fn: () => void) => () => {
      fn();
      close();
    };
    const actions: Item[] = [
      { id: 'a:people', group: 'Quick actions', title: 'Go to People', subtitle: 'Global directory', icon: <TeamOutlined />, run: go(() => void navigate({ to: '/people' })) },
      { id: 'a:who', group: 'Quick actions', title: 'Who does what', subtitle: 'Find the right team or person for a question', icon: <QuestionCircleOutlined />, run: go(() => void navigate({ to: '/who-does-what' })) },
      { id: 'a:org', group: 'Quick actions', title: 'Go to Org units', subtitle: 'Graph and list', icon: <ApartmentOutlined />, run: go(() => void navigate({ to: '/org-units' })) },
      { id: 'a:locations', group: 'Quick actions', title: 'Go to locations', subtitle: 'Map, addresses, legal entities', icon: <EnvironmentOutlined />, run: go(() => void navigate({ to: '/locations' })) },
      { id: 'a:titles', feature: 'job_titles', group: 'Quick actions', title: 'Go to job titles', subtitle: 'What each job entails', icon: <IdcardOutlined />, run: go(() => void navigate({ to: '/job-titles' })) },
      { id: 'a:growth', feature: 'growth_talks', group: 'Quick actions', title: 'Go to growth talks', subtitle: 'Due dates, my talks, team coverage', icon: <MessageOutlined />, run: go(() => void navigate({ to: '/growth-talks' })) },
      { id: 'a:okrs', feature: 'okrs', group: 'Quick actions', title: 'Go to OKRs', subtitle: 'Company, units and people', icon: <AimOutlined />, run: go(() => void navigate({ to: '/okrs' })) },
      { id: 'a:goals', feature: 'goals', group: 'Quick actions', title: 'Go to goals', subtitle: 'Goals tied to the bonus', icon: <TrophyOutlined />, run: go(() => void navigate({ to: '/goals' })) },
      { id: 'a:positions', feature: 'positions', group: 'Quick actions', title: 'Go to open positions', subtitle: 'Jobs we want to fill', icon: <SolutionOutlined />, run: go(() => void navigate({ to: '/positions' })) },
      { id: 'a:trainings', feature: 'trainings', group: 'Quick actions', title: 'Go to trainings', subtitle: 'My trainings, compliance', icon: <ReadOutlined />, run: go(() => void navigate({ to: '/trainings' })) },
      { id: 'a:changes', group: 'Quick actions', title: 'Go to change log', subtitle: 'Recent changes', icon: <HistoryOutlined />, run: go(() => void navigate({ to: '/admin/changes' })) },
      ...(me?.personId
        ? [{ id: 'a:me', group: 'Quick actions' as const, title: 'Go to my profile', subtitle: me.name, icon: <UserOutlined />, run: go(() => void navigate({ to: '/people/$personId', params: { personId: me.personId! } })) }]
        : []),
      { id: 'a:theme', group: 'Quick actions', title: `Switch to ${mode === 'dark' ? 'light' : 'dark'} theme`, icon: <BgColorsOutlined />, run: go(toggle) },
    ];
    const term = q.trim().toLowerCase();
    // HR: a date shows the org structure of that day
    const day = /^\d{4}-\d{2}-\d{2}$/.test(term) && !Number.isNaN(Date.parse(term)) && term <= isoDate() ? term : null;
    if (me?.role === 'schaffe_hr')
      actions.unshift({
        id: 'a:as-of',
        group: 'Quick actions',
        title: day ? `Org units on ${fmtDate(day)}` : 'Org units at a point in time',
        subtitle: day ? 'The structure as recorded then' : 'Pick a past day, or type it here: 2025-12-31',
        icon: <FieldTimeOutlined />,
        run: go(() => void navigate({ to: '/org-units', search: { on: day ?? isoDate() } })),
      });
    const shownActions = term ? actions.filter((a) => a.title.toLowerCase().includes(term) || (day && a.id === 'a:as-of')) : actions;
    const results: SearchResult[] = term ? (search.data ?? []) : [];
    const people = results
      .filter((r) => r.kind === 'person')
      .map<Item>((r) => ({
        id: `p:${r.id}`,
        group: 'People',
        title: r.title,
        subtitle: r.subtitle,
        icon: <PersonAvatar name={r.title} seed={r.id} size={26} />,
        run: go(() => void navigate({ to: '/people/$personId', params: { personId: r.id } })),
        secondary: talksOn ? {
          label: 'Growth talks',
          run: go(() => {
            void findPersonTalk(r.id)
              .then((talkId) => {
                if (talkId) void navigate({ to: '/growth-talks/$talkId', params: { talkId } });
                else {
                  void message.info(`No growth talks of ${r.title} are visible to you`);
                  void navigate({ to: '/people/$personId', params: { personId: r.id } });
                }
              })
              .catch((e: Error) => void message.error(e.message));
          }),
        } : undefined,
      }));
    const orgs = results
      .filter((r) => r.kind === 'org_unit')
      .map<Item>((r) => {
        const kind: OrgUnitKind = units.map.get(r.id)?.kind ?? 'team';
        return {
          id: `o:${r.id}`,
          group: 'Org units',
          title: r.title,
          subtitle: r.subtitle,
          icon: (
            <span className="k-kind-dot" style={{ background: KIND_META[kind].color }}>
              <KindIcon kind={kind} />
            </span>
          ),
          run: go(() => void navigate({ to: '/org-units/$orgUnitId', params: { orgUnitId: r.id } })),
        };
      });
    // the group holding the best-ranked hit comes first (results arrive sorted by rank)
    const groupsByRank = results[0]?.kind === 'org_unit' ? [...orgs, ...people] : [...people, ...orgs];
    return term ? [...groupsByRank, ...shownActions] : shownActions;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, search.data, mode, me, units.map, talksOn]);
  const items = allItems.filter((i) => !i.feature || isOn(i.feature));

  useEffect(() => setActive(0), [debounced, search.data]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = items[active];
      if (e.shiftKey && it?.secondary) it.secondary.run();
      else it?.run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const groups: Array<{ name: string; items: Array<Item & { idx: number }> }> = [];
  items.forEach((it, idx) => {
    let g = groups.find((x) => x.name === it.group);
    if (!g) groups.push((g = { name: it.group, items: [] }));
    g.items.push({ ...it, idx });
  });

  const term = q.trim();
  const loading = term !== '' && (search.isFetching || debounced !== q);

  return (
    <Modal
      open={open}
      onCancel={close}
      footer={null}
      closable={false}
      width={640}
      style={{ top: 88 }}
      className="k-palette"
      styles={{ container: { padding: 0, overflow: 'hidden' }, body: { padding: 0 } }}
      destroyOnHidden
      keyboard={false}
      aria-label="Command palette"
    >
      <div className="k-palette-input-row">
        {loading ? <LoadingOutlined className="k-palette-icon" /> : <SearchOutlined className="k-palette-icon" />}
        <input
          autoFocus
          className="k-palette-input"
          placeholder="Search people, org units, actions…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Search"
          role="combobox"
          aria-expanded
          aria-controls="k-palette-list"
          aria-activedescendant={items[active] ? `k-pal-${active}` : undefined}
        />
        <kbd className="k-kbd">Esc</kbd>
      </div>
      <div className="k-palette-list" ref={listRef} id="k-palette-list" role="listbox">
        {term && !loading && items.length === 0 && <div className="k-palette-empty">No results for “{term}”</div>}
        {groups.map((g) => (
          <div key={g.name} className="k-palette-group">
            <div className="k-palette-group-title">{g.name}</div>
            {g.items.map((it) => (
              <div
                key={it.id}
                id={`k-pal-${it.idx}`}
                data-idx={it.idx}
                role="option"
                aria-selected={it.idx === active}
                className={`k-palette-item${it.idx === active ? ' is-active' : ''}`}
                onMouseMove={() => it.idx !== active && setActive(it.idx)}
                onClick={it.run}
              >
                <span className="k-palette-item-icon">{it.icon}</span>
                <span className="k-palette-item-text">
                  <span className="k-palette-item-title">{it.title}</span>
                  {it.subtitle && <span className="k-palette-item-sub">{it.subtitle}</span>}
                </span>
                {it.secondary && it.idx === active && (
                  <button
                    type="button"
                    className="k-palette-secondary"
                    onClick={(e) => {
                      e.stopPropagation();
                      it.secondary!.run();
                    }}
                  >
                    <MessageOutlined /> {it.secondary.label} <kbd className="k-kbd">⇧↵</kbd>
                  </button>
                )}
                {it.idx === active && <EnterOutlined className="k-palette-enter" />}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="k-palette-foot">
        <span>
          <kbd className="k-kbd">↑</kbd>
          <kbd className="k-kbd">↓</kbd> navigate
        </span>
        <span>
          <kbd className="k-kbd">↵</kbd> open
        </span>
        {talksOn && (
          <span>
            <kbd className="k-kbd">⇧↵</kbd> person’s growth talks
          </span>
        )}
        <span>
          <kbd className="k-kbd">Esc</kbd> close
        </span>
      </div>
    </Modal>
  );
}
