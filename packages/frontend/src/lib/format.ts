import { tr } from './i18n.ts';
/** Date & number formatting. All dates are shown as ISO `YYYY-MM-DD` (European, unambiguous). */

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date as `YYYY-MM-DD`. */
export function isoDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `YYYY-MM-DD` for a date string (already ISO) or timestamp; `—` for empty. */
export function fmtDate(value: string | null | undefined): string {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : isoDate(d);
}

/** `YYYY-MM-DD HH:mm` in local time. */
export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${isoDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** `2026-11` → `Nov 2026` style short month for chart axes. */
export function fmtMonth(value: string): string {
  const [y, m] = value.split('-');
  const names = [tr('Jan'), tr('Feb'), tr('Mar'), tr('Apr'), tr('May'), tr('Jun'), tr('Jul'), tr('Aug'), tr('Sep'), tr('Oct'), tr('Nov'), tr('Dec')];
  return `${names[Number(m) - 1] ?? m} ${y?.slice(2)}`;
}

const nf = new Intl.NumberFormat('de-DE');
export const fmtNumber = (n: number | null | undefined) => (n == null ? '—' : nf.format(n));

/** Days → `4 y 3 mo` / `3 mo` / `12 d`. */
export function fmtTenure(days: number | null | undefined): string {
  if (days == null) return '—';
  if (days < 31) return tr('{days} d', { days });
  const months = Math.floor(days / 30.4375);
  const y = Math.floor(months / 12);
  const mo = months % 12;
  if (y === 0) return tr('{mo} mo', { mo });
  return mo ? tr('{y} y {mo} mo', { y, mo }) : tr('{y} y', { y });
}

/** Whole days between today and an ISO date (positive = future). */
export function daysFromToday(date: string): number {
  const t = new Date(isoDate() + 'T00:00:00');
  const d = new Date(date + 'T00:00:00');
  return Math.round((d.getTime() - t.getTime()) / 86_400_000);
}

export function relativeDays(date: string): string {
  const n = daysFromToday(date);
  if (n === 0) return tr('today');
  if (n === 1) return tr('tomorrow');
  if (n === -1) return tr('yesterday');
  return n > 0 ? tr('in {n} days', { n }) : tr('{x} days ago', { x: -n });
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export const humanize = (s: string) => tr(s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));

const ROLE_LABELS: Record<string, string> = {
  schaffe_hr: tr('HR admin'),
  schaffe_employee: tr('Employee'),
  schaffe_admin: tr('Admin'),
  schaffe_service: tr('Service'),
};
export const roleLabel = (role: string) => ROLE_LABELS[role] ?? humanize(role.replace(/^schaffe_/, ''));
