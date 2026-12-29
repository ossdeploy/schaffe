/**
 * Trainings mock data (docs/00_implementation_plan.md §18.5): four small SCORM 1.2 courses with a quiz, assigned by the HR admin,
 * and the results people had since. Backdated, so the dashboard has a trend.
 */
import type { Knex } from 'knex';
import { addDays } from './random.js';

type Actor = { id: string; email: string };
interface Course {
  title: string;
  description: string;
  text: string;
  question: string;
  /** the first one is right */
  answers: [string, string, string];
  assignments: { unit: string; days: [assigned: number, due: number]; done: number }[];
}

/** `days` relative to today; `done` = share of the people who have passed by now. */
const COURSES: Course[] = [
  {
    title: 'Information security basics', description: 'Phishing, passwords and what to report. For everybody, once a year.',
    text: 'Attackers rarely break in, they log in. Check the sender, never share a password, and report anything odd at once.',
    question: 'You receive an unexpected e-mail that asks for your password. What do you do?',
    answers: ['Report it and do not answer', 'Answer if it looks genuine', 'Forward it to colleagues'],
    assignments: [{ unit: 'BFS', days: [-150, -90], done: 0.94 }],
  },
  {
    title: 'Data protection at work', description: 'What the GDPR means for daily work.',
    text: 'Use personal data only for the purpose it was collected for, and only as long as you need it.',
    question: 'A colleague asks for a list of private phone numbers. What do you do?',
    answers: ['Ask what for, and check whether it is permitted', 'Send it, they are a colleague', 'Post it in the team channel'],
    assignments: [{ unit: 'BFS', days: [-70, 20], done: 0.58 }],
  },
  {
    title: 'Secure coding', description: 'Injection, access control and secrets in code.',
    text: 'Never trust input, check every access on the server, and keep secrets out of the repository.',
    question: 'How do you pass user input to a database query?',
    answers: ['As a parameter', 'Concatenated into the SQL text', 'After removing all quotes'],
    assignments: [{ unit: 'ENG', days: [-55, -12], done: 0.78 }],
  },
  {
    title: 'Equal treatment in recruiting', description: 'AGG for everybody who takes part in interviews.',
    text: 'Judge skills, not people. Questions about family plans, health or religion do not belong in an interview.',
    question: 'Which question is allowed in an interview?',
    answers: ['Which projects have you led?', 'Do you plan to have children?', 'Which church do you belong to?'],
    assignments: [{ unit: 'FIN-PPL', days: [-20, 10], done: 0.4 }],
  },
];

const html = (c: Course) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>${c.title}</title>
<style>body{font:17px/1.6 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;color:#18181b}button{font:inherit;padding:8px 18px;border:0;border-radius:8px;background:#4f46e5;color:#fff;cursor:pointer}label{display:block;margin:10px 0}fieldset{border:1px solid #d4d4d8;border-radius:10px;margin:28px 0;padding:12px 20px}</style>
<h1>${c.title}</h1><p>${c.text}</p>
<form><fieldset><legend>${c.question}</legend>
${[1, 0, 2].map((i) => `<label><input type="radio" name="a" value="${i}" required> ${c.answers[i]}</label>`).join('\n')}
</fieldset><button>Submit</button></form><p id="result" role="status"></p>
<script>
// finds the SCORM 1.2 API as real courses do
var win = window; while (!win.API && win.parent !== win) win = win.parent;
var api = win.API;
api.LMSInitialize('');
if (api.LMSGetValue('cmi.core.lesson_status') === 'passed') document.getElementById('result').textContent = 'You have passed this training.';
else { api.LMSSetValue('cmi.core.lesson_status', 'incomplete'); api.LMSCommit(''); }
document.querySelector('form').onsubmit = function (e) {
  e.preventDefault();
  var right = new FormData(e.target).get('a') === '0';
  api.LMSSetValue('cmi.core.score.min', '0'); api.LMSSetValue('cmi.core.score.max', '100');
  api.LMSSetValue('cmi.core.score.raw', right ? '100' : '0');
  api.LMSSetValue('cmi.core.lesson_status', right ? 'passed' : 'failed');
  api.LMSCommit('');
  document.getElementById('result').textContent = right ? 'Correct. You have passed this training.' : 'Not correct. Read the text again and retry.';
};
window.addEventListener('pagehide', function () { api.LMSFinish(''); });
</script></html>`;

export async function seedTrainings(trx: Knex.Transaction, input: { today: string; hrAdmin: Actor }): Promise<Record<string, number>> {
  const { today, hrAdmin } = input;
  const actAs = (actor: Actor, at: string) =>
    trx.raw(`select set_config('schaffe.actor', ?, true), set_config('schaffe.actor_email', ?, true), set_config('schaffe.occurred_at', ?, true)`, [actor.id, actor.email, at]);
  const insert = async (table: string, row: object) => ((await trx(table).insert(row).returning('id')) as { id: string }[])[0]!.id;

  for (const [n, course] of COURSES.entries()) {
    const first = addDays(today, course.assignments[0]!.days[0] - 3);
    await actAs(hrAdmin, `${first}T09:00:00Z`);
    const trainingId = await insert('schaffe.trainings', {
      title: course.title, description: course.description, package_name: `demo-course-${n + 1}.zip`, package_uploaded_at: `${first}T09:00:00Z`,
      created_at: `${first}T09:00:00Z`, updated_at: `${first}T09:00:00Z`,
    });
    const packageId = await insert('app_private.scorm_packages', { training_id: trainingId, version: '1.2', launch_path: 'index.html', mastery_score: 80 });
    await trx('app_private.scorm_files').insert({ package_id: packageId, path: 'index.html', content_type: 'text/html; charset=utf-8', content: Buffer.from(html(course)) });

    for (const a of course.assignments) {
      const assignedOn = addDays(today, a.days[0]);
      const span = a.days[1] - a.days[0];
      const unit = (await trx('schaffe.org_units').where({ code: a.unit }).first('id')) as { id: string };
      await actAs(hrAdmin, `${assignedOn}T10:00:00Z`);
      // the trigger creates the records as of that day
      const assignmentId = await insert('schaffe.training_assignments', {
        training_id: trainingId, org_unit_id: unit.id, assigned_on: assignedOn, due_on: addDays(assignedOn, span),
      });
      // joiners since then have been assigned on their first day
      await trx.raw(
        `update schaffe.training_records r set assigned_on = p.start_date, due_on = p.start_date + ?::int
         from schaffe.people p where p.id = r.person_id and r.assignment_id = ? and p.start_date > r.assigned_on`, [span, assignmentId]);
      // r1: whether, r2: when (most shortly before the due date, some late), r3: score. Stable per person and course.
      await trx.raw(
        `with rnd as (
           select r.id, r.person_id, r.assigned_on, r.due_on,
             abs(hashtext(p.employee_number || 'a' || ?)) % 1000 / 1000.0 as r1, abs(hashtext(p.employee_number || 'b' || ?)) % 1000 / 1000.0 as r2,
             abs(hashtext(p.employee_number || 'c' || ?)) % 5 as r3
           from schaffe.training_records r join schaffe.people p on p.id = r.person_id
           where r.assignment_id = ? and p.email::text not in ('employee@blackforest-sensors.example')
         ), done as (
           select *, least(current_date - 1, r.assigned_on + 1 + (sqrt(r2) * (r.due_on - r.assigned_on) * 1.25)::int) as day from rnd r where r1 < ? and assigned_on < current_date - 2
         ), attempts as (
           insert into schaffe.training_attempts (training_id, person_id, status, score, started_at, completed_at)
           select ?, person_id, 'passed', 80 + 5 * r3, day + time '09:00', day + time '09:25' from done
         )
         update schaffe.training_records r set completed_on = d.day from done d where d.id = r.id`,
        [n, n, n, assignmentId, a.done, trainingId]);
    }
  }
  const { rows } = (await trx.raw(`
    select (select count(*) from schaffe.trainings)::int as trainings, count(*)::int as records, count(completed_on)::int as completed,
      count(*) filter (where completed_on is null and due_on < current_date)::int as past_due from schaffe.training_records`)) as { rows: Record<string, number>[] };
  return rows[0]!;
}
