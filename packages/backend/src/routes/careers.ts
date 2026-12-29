import { careerJobSchema, type CareerJob } from '@schaffe/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Knex } from 'knex';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { errors } from '../schemas.js';

const EXAMPLE: CareerJob = {
  id: '6b1f3c1e-6a53-4d0e-9d5c-2f6f6c0b1a11', title: 'Frontend Engineer', location: 'Freiburg', country_code: 'DE', worker_type: 'employee',
  department: 'Software', description: '## Your tasks', opened_on: '2026-12-01', start_date: '2027-03-01', job_url: null, contact_email: 'jobs@blackforest-sensors.example',
};

/** Is the career page switched on? Without open positions nobody could close one in the app, so it needs both. */
export const careersOn = async (db: Knex): Promise<boolean> =>
  Number((await db('schaffe.features').whereIn('key', ['careers', 'positions']).where({ enabled: true }).count('* as n').first())?.n) === 2;

/** Exactly what outsiders may know. A new column of `positions` stays out unless it is added here and to the schema. */
async function loadJobs(db: Knex, id?: string): Promise<CareerJob[]> {
  const { rows } = (await db.raw(
    `select p.id, p.title, btrim(p.location) as location, p.country_code, p.worker_type::text, u.name as department, p.description,
       p.opened_on::text, p.target_start_date::text as start_date, p.job_url, p.contact_email
     from schaffe.positions p join schaffe.org_units u on u.id = p.org_unit_id
     where p.status = 'open' and p.external and (?::text is null or p.id::text = ?)
     order by p.opened_on desc, p.title, p.id`,
    [id ?? null, id ?? null],
  )) as { rows: CareerJob[] };
  return rows;
}

const loadCompany = async (db: Knex): Promise<string> =>
  ((await db.raw(
    `select u.name from schaffe.org_units u where u.kind = 'company' and schaffe.is_current(u.valid_from, u.valid_to) order by u.created_at, u.id limit 1`,
  )) as { rows: { name: string }[] }).rows[0]?.name ?? '';

/** Public on purpose, the only data without signing in: open positions that HR announces externally. */
export const careerRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  const notFound = { statusCode: 404, error: 'Not Found', message: 'not found' };

  app.get(
    '/api/careers',
    {
      schema: {
        tags: ['careers'],
        summary: 'Open positions for outsiders (public)',
        description: 'Data of the career page: open positions that HR announces externally. 404 while HR has the career page switched off.',
        response: {
          200: z.object({ company: z.string(), jobs: z.array(careerJobSchema) }).meta({ example: { company: 'Black Forest Sensors', jobs: [EXAMPLE] } }),
          404: errors[404],
          500: errors[500],
        },
      },
    },
    async (_request, reply) => {
      if (!(await careersOn(ctx.db))) return reply.code(404).send(notFound);
      return { company: await loadCompany(ctx.db), jobs: await loadJobs(ctx.db) };
    },
  );

  app.get(
    '/api/careers/:id',
    {
      schema: {
        tags: ['careers'],
        summary: 'One open position for outsiders (public)',
        description: 'A position that is not open, not external or does not exist gives the same 404.',
        params: z.object({ id: z.string().meta({ example: EXAMPLE.id }) }),
        response: { 200: z.object({ company: z.string(), job: careerJobSchema }).meta({ example: { company: 'Black Forest Sensors', job: EXAMPLE } }), 404: errors[404], 500: errors[500] },
      },
    },
    async (request, reply) => {
      const job = (await careersOn(ctx.db)) ? (await loadJobs(ctx.db, request.params.id))[0] : undefined;
      if (!job) return reply.code(404).send(notFound);
      return { company: await loadCompany(ctx.db), job };
    },
  );
};
