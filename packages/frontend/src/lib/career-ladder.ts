/** A job title is a level of the career ladder plus a job: "Senior Backend Engineer", "Intern – Marketing". */

/** `levels` as HR ordered them, lowest first; '' is the plain title. */
export function splitTitle(title: string, levels: string[]): { job: string; level: string } {
  const t = title.trim();
  // longest first, so that "Senior Staff" wins over "Senior"
  for (const level of levels.filter(Boolean).sort((a, b) => b.length - a.length)) {
    if (!t.toLowerCase().startsWith(`${level.toLowerCase()} `)) continue;
    const job = t.slice(level.length).replace(/^\s+([–-]\s+)?/, '');
    if (job) return { job, level };
  }
  return { job: t, level: '' };
}

/** Titles by job, each job's titles from the lowest to the highest level. */
export function groupByJob<T extends { name: string }>(titles: T[], levels: string[]): { job: string; levels: (T & { level: string })[] }[] {
  const jobs = new Map<string, (T & { level: string })[]>();
  for (const t of titles) {
    const { job, level } = splitTitle(t.name, levels);
    jobs.set(job, [...(jobs.get(job) ?? []), { ...t, level }]);
  }
  return [...jobs]
    .map(([job, list]) => ({ job, levels: list.sort((a, b) => levels.indexOf(a.level) - levels.indexOf(b.level)) }))
    .sort((a, b) => a.job.localeCompare(b.job));
}
