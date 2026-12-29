import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { MAX_SCORM_PACKAGE_MB } from '@schaffe/shared';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { actorSub, type Principal } from '../lib/auth.js';
import { ScormError } from '../lib/scorm.js';
import { playerPage } from '../lib/scorm-player.js';
import { findFile, launchToken, loadLaunch, saveProgress, startAttempt, storePackage, verifyLaunchToken } from '../lib/trainings.js';
import { errors, trainingLaunchSchema, trainingParamsSchema } from '../schemas.js';
import { requirePrincipal } from './rest-proxy.js';

const NOT_CONFIGURED = 'courses need their own host name: set SCORM_BASE_URL';

/** Course files and results. Everything else about trainings goes through /api/rest (trainings, training_assignments, training_records). */
export const trainingRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { env, db } = ctx;
  const common = { tags: ['trainings'], security: [{ cookieAuth: [] }, { bearerAuth: [] }] as { [name: string]: string[] }[] };
  const principals = new WeakMap<FastifyRequest, Principal>();
  const send = (reply: FastifyReply, statusCode: 400 | 403 | 404 | 503, error: string, message: string) => reply.code(statusCode).send({ statusCode, error, message });

  app.addContentTypeParser('application/zip', { parseAs: 'buffer', bodyLimit: MAX_SCORM_PACKAGE_MB * 1024 * 1024 }, (_request, body, done) => done(null, body));

  app.put(
    '/api/trainings/:id/package',
    {
      // before the body is read: nobody else may send us 100 MB
      onRequest: async (request, reply) => {
        const principal = await requirePrincipal(ctx, request, reply);
        if (!principal) return reply;
        if (principal.role !== 'schaffe_hr') return send(reply, 403, 'Forbidden', 'HR only');
        if (!env.SCORM_BASE_URL) return send(reply, 503, 'Service Unavailable', NOT_CONFIGURED);
        principals.set(request, principal);
      },
      schema: {
        ...common,
        summary: 'Upload the course of a training (HR)',
        description:
          `Body: a SCORM 1.2 or 2004 package with one SCO, as zip (\`Content-Type: application/zip\`, at most ${MAX_SCORM_PACKAGE_MB} MB). Replaces the ` +
          'course before; people in the middle of it start again. Results are kept.',
        consumes: ['application/zip'],
        params: trainingParamsSchema,
        querystring: z.object({ name: z.string().trim().min(1).max(200).describe('File name, shown to HR').meta({ example: 'information-security.zip' }) }),
        response: { 204: z.null().describe('Stored'), 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500], 503: errors[503] },
      },
    },
    async (request, reply) => {
      const principal = principals.get(request)!;
      if (!Buffer.isBuffer(request.body)) return send(reply, 400, 'Bad Request', 'send the zip file with Content-Type: application/zip');
      try {
        const found = await storePackage(db, request.params.id, request.query.name, request.body, { sub: actorSub(principal), email: principal.email });
        if (!found) return send(reply, 404, 'Not Found', 'no such training');
      } catch (err) {
        if (err instanceof ScormError) return send(reply, 400, 'Bad Request', err.message);
        throw err;
      }
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/api/trainings/:id/launch',
    {
      schema: {
        ...common,
        summary: 'Open a training',
        description: 'Starts or resumes the attempt of the caller and returns the address of the course, valid for 12 hours, to show in an iframe. For people the training is assigned to, and HR.',
        params: trainingParamsSchema,
        response: { 200: trainingLaunchSchema, 400: errors[400], 401: errors[401], 403: errors[403], 404: errors[404], 500: errors[500], 503: errors[503] },
      },
    },
    async (request, reply) => {
      const principal = await requirePrincipal(ctx, request, reply);
      if (!principal) return reply;
      if (!env.SCORM_BASE_URL) return send(reply, 503, 'Service Unavailable', NOT_CONFIGURED);
      if (!principal.personId || principal.role === 'schaffe_admin') return send(reply, 403, 'Forbidden', 'only people in the directory can take trainings');
      const started = await startAttempt(db, request.params.id, { sub: principal.personId, email: principal.email }, principal.role === 'schaffe_hr');
      if (started === 'no_course') return send(reply, 404, 'Not Found', 'this training has no course yet');
      if (started === 'not_assigned') return send(reply, 403, 'Forbidden', 'this training is not assigned to you');
      return { url: `${env.SCORM_BASE_URL}/scorm/${launchToken(env.SESSION_SECRET, started.attemptId)}/player` };
    },
  );

  if (!env.SCORM_BASE_URL) return;

  // ── on the host of the courses (plugins/security.ts answers /scorm/* only there, and nothing else) ──
  const appOrigin = new URL(env.PUBLIC_BASE_URL).origin;
  // Courses are foreign code: no other hosts, so they cannot send data about people elsewhere.
  const CSP =
    "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; " + `frame-ancestors 'self' ${appOrigin}`;
  const hidden = { hide: true };
  const params = z.object({ token: z.string() });
  const gone = (reply: FastifyReply) => reply.code(404).type('text/plain').send('This training is no longer open. Close it and start it again.');
  const attemptOf = (request: { params: { token: string } }) => verifyLaunchToken(env.SESSION_SECRET, request.params.token);

  await app.register(async (course) => {
    course.addHook('onRequest', async (_request, reply) => void reply.header('Content-Security-Policy', CSP));

    const typed = course as unknown as typeof app;
    typed.get('/scorm/:token/player', { schema: { ...hidden, params } }, async (request, reply) => {
      const attemptId = attemptOf(request);
      const launch = attemptId && (await loadLaunch(db, attemptId));
      if (!launch) return gone(reply);
      const v2004 = launch.version === '2004';
      const entry = Object.keys(launch.cmi).length > 0 ? 'resume' : 'ab-initio';
      const mastery = launch.masteryScore;
      const page = playerPage({
        version: launch.version,
        title: launch.title,
        fixed: {
          'cmi.launch_data': launch.launchData,
          ...(v2004
            ? { 'cmi.learner_id': launch.personId, 'cmi.learner_name': launch.personName, 'cmi.entry': entry, ...(mastery === null ? {} : { 'cmi.scaled_passing_score': String(mastery / 100) }) }
            : { 'cmi.core.student_id': launch.personId, 'cmi.core.student_name': launch.personName, 'cmi.core.entry': entry, 'cmi.student_data.mastery_score': mastery === null ? '' : String(mastery) }),
        },
        saved: launch.cmi,
        launchUrl: `files/${launch.launchPath}`,
        appOrigin,
      });
      return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(page);
    });

    typed.post(
      '/scorm/:token/commit',
      { schema: { ...hidden, params, body: z.object({ seq: z.number().int().nonnegative(), cmi: z.record(z.string().startsWith('cmi.').max(255), z.string()) }) } },
      async (request, reply) => {
        const attemptId = attemptOf(request);
        if (!attemptId || !(await saveProgress(db, attemptId, request.body.seq, request.body.cmi))) return gone(reply);
        return reply.code(204).send(null);
      },
    );

    typed.get('/scorm/:token/files/*', { schema: { ...hidden, params: params.extend({ '*': z.string() }) } }, async (request, reply) => {
      const attemptId = attemptOf(request);
      const file = attemptId && (await findFile(db, attemptId, request.params['*']));
      if (!file) return gone(reply);
      reply.header('Cache-Control', 'private, max-age=43200').header('Accept-Ranges', 'bytes').type(file.contentType);
      // browsers seek in videos with a single range; Safari plays none without
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
      if (!range || (!range[1] && !range[2])) return reply.send(await file.read(0, file.size - 1));
      const start = range[1] ? Number(range[1]) : Math.max(0, file.size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), file.size - 1) : file.size - 1;
      if (start > end) return reply.code(416).header('Content-Range', `bytes */${file.size}`).send();
      return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${file.size}`).send(await file.read(start, end));
    });
  });
};
