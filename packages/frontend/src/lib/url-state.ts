/** View state that lives in the URL, so that a reload or a shared link shows the same page. */
import { useNavigate, useSearch } from '@tanstack/react-router';

export type UrlPatch = Record<string, string | number | undefined>;

/** Every param of the current URL, and a setter that changes some of them; `undefined` removes one. */
export function useUrlParams(): [Record<string, unknown>, (patch: UrlPatch) => void] {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const navigate = useNavigate();
  return [search, (patch) => void navigate({ to: '.', search: ((prev: object) => ({ ...prev, ...patch })) as never, replace: true, resetScroll: false })];
}

/** One of a few choices; the first is the default and stays out of the URL. */
export function useUrlChoice<T extends string | number>(key: string, choices: readonly [T, ...T[]]): [T, (v: T) => void] {
  const [params, set] = useUrlParams();
  return [choices.find((c) => String(c) === String(params[key])) ?? choices[0], (v) => set({ [key]: v === choices[0] ? undefined : v })];
}

export const tableParam = (table: string | undefined, param: string) => (table ? `${table}-${param}` : param);

export function useUrlPage(table?: string): number {
  const n = Number(useUrlParams()[0][tableParam(table, 'page')]);
  return Number.isInteger(n) && n > 0 ? n : 1;
}
