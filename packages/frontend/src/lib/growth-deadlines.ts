/** What I have to do for growth talks and by when, and what is done. */
import type { GrowthActionItem, GrowthTalk, GrowthTalkTemplate } from '@schaffe/shared';

export type DeadlineTalk = Pick<
  GrowthTalk,
  'id' | 'template_id' | 'scheduled_at' | 'status' | 'completed_at' | 'person_ack_at' | 'summary' | 'prep_shared_at' | 'person_id' | 'person_name' | 'host_name' | 'person_prep' | 'host_prep'
>;

export interface Deadline {
  key: string;
  kind: 'prep' | 'talk' | 'summary' | 'ack' | 'item';
  talkId: string;
  /** as the host of the talk, so for somebody else */
  asHost: boolean;
  /** local calendar day, `YYYY-MM-DD` */
  day: string;
  label: string;
  /** a talk itself is an appointment, never "overdue" */
  state: 'open' | 'done' | 'overdue';
  /** when it was done, if recorded: a timestamp */
  doneAt?: string | null;
}

/** Same period after which the database calls a scheduled talk overdue. */
const DAYS_AFTER_TALK = 14;

const localDay = (d: Date) => d.toLocaleDateString('sv-SE');
const daysAfter = (ts: string) => {
  const d = new Date(ts);
  d.setDate(d.getDate() + DAYS_AFTER_TALK);
  return localDay(d);
};

export function growthDeadlines(talks: DeadlineTalk[], items: GrowthActionItem[], templates: GrowthTalkTemplate[], me: string, now = new Date()): Deadline[] {
  const today = localDay(now);
  const open = (day: string) => (day < today ? 'overdue' : 'open');
  const out: Deadline[] = [];

  for (const t of talks) {
    const isPerson = t.person_id === me;
    const other = isPerson ? t.host_name : t.person_name;
    const add = (kind: Deadline['kind'], day: string, label: string, state: Deadline['state'], doneAt?: string | null) =>
      out.push({ key: `${t.id}:${kind}`, kind, talkId: t.id, asHost: !isPerson, day, label, state, doneAt });

    if (t.status === 'completed') {
      add('talk', localDay(new Date(t.scheduled_at)), `Talk with ${other}`, 'done');
      if (isPerson && t.summary) {
        const day = daysAfter(t.completed_at ?? t.scheduled_at);
        add('ack', day, `Acknowledge summary · ${other}`, t.person_ack_at ? 'done' : open(day), t.person_ack_at);
      }
      if (!isPerson && t.summary) add('summary', daysAfter(t.scheduled_at), `Write summary · ${other}`, 'done', t.completed_at);
      continue;
    }
    if (t.status !== 'scheduled') continue;

    const mine = templates.find((x) => x.id === t.template_id)?.sections.filter((s) => s.owner === (isPerson ? 'person' : 'host')) ?? [];
    if (mine.length > 0 && new Date(t.scheduled_at) > now) {
      const prep = isPerson ? t.person_prep : t.host_prep;
      const day = localDay(new Date(t.prep_shared_at));
      add('prep', day, `Prepare talk · ${other}`, mine.every((s) => prep?.[s.key]?.trim()) ? 'done' : open(day));
    }
    const at = new Date(t.scheduled_at);
    add('talk', localDay(at), `${at.toTimeString().slice(0, 5)} Talk with ${other}`, 'open');
    if (!isPerson) {
      const day = daysAfter(t.scheduled_at);
      add('summary', day, `Write summary · ${other}`, open(day));
    }
  }
  const hosted = new Set(talks.filter((t) => t.person_id !== me).map((t) => t.id));
  for (const i of items)
    if (i.due_date) out.push({ key: i.id, kind: 'item', talkId: i.talk_id, asHost: hosted.has(i.talk_id), day: i.due_date, label: i.title, state: i.status === 'done' ? 'done' : open(i.due_date), doneAt: i.done_at });

  return out.sort((a, b) => a.day.localeCompare(b.day) || a.label.localeCompare(b.label));
}
