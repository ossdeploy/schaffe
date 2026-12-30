/**
 * One cell of the talk agenda (person prep / host prep / shared notes of one section).
 * Editable cells autosave through `api.set_growth_talk_section` (per section — the other party's sections are never
 * overwritten), debounced, with a saved indicator. Server updates (polling) are applied only while the cell is neither
 * focused nor holding unsaved text.
 */
import { CheckOutlined, LoadingOutlined, WarningOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { Input, Tooltip } from 'antd';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { GrowthTalkTextField } from '@schaffe/shared';
import { applySectionResult, setTalkSection } from '@/api/growth';
import { fmtTime } from '@/lib/growth';
import { tr } from '@/lib/i18n';

// ─── unsaved-changes registry (beforeunload + page-level indicator) ──────
const pending = new Set<string>();
const errors = new Set<string>();
const listeners = new Set<() => void>();
let snapshot = { pending: 0, errors: 0 };
const emit = () => {
  snapshot = { pending: pending.size, errors: errors.size };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useSaveState = () => useSyncExternalStore(subscribe, () => snapshot);
export const hasUnsavedChanges = () => pending.size > 0;

type State = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface Props {
  talkId: string;
  field: GrowthTalkTextField;
  sectionKey: string;
  /** label of the column, e.g. "Mia's prep" */
  label: string;
  /** server value */
  value: string | null | undefined;
  editable: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  debounceMs?: number;
}

export function SectionField({
  talkId,
  field,
  sectionKey,
  label,
  value,
  editable,
  placeholder,
  autoFocus,
  debounceMs = 900,
}: Props) {
  const qc = useQueryClient();
  const id = `${talkId}:${field}:${sectionKey}`;
  const server = value ?? '';
  const [text, setText] = useState(server);
  const [state, setState] = useState<State>('idle');
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(server);
  const lastSaved = useRef(server);
  const saving = useRef(false);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // adopt server changes (other party / other tab) when we have nothing local
  useEffect(() => {
    if (focused.current || saving.current || latest.current !== lastSaved.current) return;
    if (server !== lastSaved.current) {
      lastSaved.current = server;
      latest.current = server;
      setText(server);
    }
  }, [server]);

  const markPending = useCallback(
    (on: boolean) => {
      if (on) pending.add(id);
      else pending.delete(id);
      emit();
    },
    [id],
  );

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (saving.current) return; // the running save re-checks when it finishes
    const body = latest.current;
    if (body === lastSaved.current) {
      markPending(false);
      return;
    }
    saving.current = true;
    setState('saving');
    try {
      const map = await setTalkSection(talkId, field, sectionKey, body.trim() ? body : null);
      lastSaved.current = body;
      applySectionResult(qc, talkId, field, map);
      setSavedAt(fmtTime(new Date().toISOString()));
      setError(null);
      errors.delete(id);
      saving.current = false;
      if (latest.current !== lastSaved.current) {
        setState('dirty');
        void flush();
      } else {
        setState('saved');
        markPending(false);
      }
    } catch (e) {
      saving.current = false;
      setState('error');
      setError(e instanceof Error ? e.message : tr('Could not save'));
      errors.add(id);
      emit();
    }
  }, [talkId, field, sectionKey, qc, id, markPending]);

  // save what is left when the cell unmounts (navigation inside the SPA)
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (latest.current !== lastSaved.current && !saving.current) {
        const body = latest.current;
        void setTalkSection(talkId, field, sectionKey, body.trim() ? body : null)
          .then((map) => applySectionResult(qc, talkId, field, map))
          .finally(() => {
            pending.delete(id);
            emit();
          });
      }
      errors.delete(id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const onChange = (v: string) => {
    setText(v);
    latest.current = v;
    setState('dirty');
    markPending(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), debounceMs);
  };

  const status =
    state === 'saving' || state === 'dirty' ? (
      <span className="k-save is-saving">
        <LoadingOutlined />{' '}{tr('Saving…')}
      </span>
    ) : state === 'saved' ? (
      <span className="k-save is-saved">
        <CheckOutlined />{' '}{tr('Saved')}{' '}{savedAt}
      </span>
    ) : state === 'error' ? (
      <Tooltip title={error}>
        <button type="button" className="k-save is-error" onClick={() => void flush()}>
          <WarningOutlined />{' '}{tr('Not saved · retry')}
        </button>
      </Tooltip>
    ) : null;

  return (
    <div className={`k-cell${editable ? ' is-editable' : ''}`}>
      <div className="k-cell-head">
        <span className="k-cell-label">{label}</span>
        <span style={{ flex: 1 }} />
        {editable && status}
      </div>
      {editable ? (
        <Input.TextArea
          value={text}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => (focused.current = true)}
          onBlur={() => {
            focused.current = false;
            void flush();
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
              e.preventDefault();
              void flush();
            }
          }}
          autoSize={{ minRows: 2, maxRows: 16 }}
          placeholder={placeholder}
          variant="borderless"
          className="k-cell-input"
          aria-label={label}
          autoFocus={autoFocus}
        />
      ) : (
        <div className="k-cell-text">{server}</div>
      )}
    </div>
  );
}
