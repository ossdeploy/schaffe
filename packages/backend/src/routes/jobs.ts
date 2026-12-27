import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { jobBoardSchema } from '@schaffe/shared';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { loadFeedJobs, renderJobFeed } from '../lib/job-feed.js';
import { errors } from '../schemas.js';

/** Public on purpose: job boards crawl it. It lists nothing but open positions HR selected for that board. */
export const jobRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.get(
    '/api/jobs/feed/:board.xml',
    {
      schema: {
        tags: ['jobs'],
        summary: 'Job board feed (public)',
        description:
          'XML feed a job board crawls: the open positions HR selected for this board. A position that is filled, paused or ' +
          'deselected disappears from the feed. Register the URL with the board; no authentication.',
        params: z.object({ board: jobBoardSchema.meta({ example: 'linkedin' }) }),
        querystring: z.object({
          companyId: z.string().regex(/^\d{1,20}$/).optional().describe('LinkedIn company page id, added to every job (linkedin only)').meta({ example: '1234567' }),
        }),
        produces: ['application/xml'],
        response: {
          200: z.string().describe('XML document (application/xml)').meta({
            example: '<?xml version="1.0" encoding="utf-8"?>\n<source>\n  <job>\n    <partnerJobId>6b1f…</partnerJobId>\n    <title>Frontend Engineer</title>\n  </job>\n</source>\n',
          }),
          400: errors[400],
          500: errors[500],
        },
      },
    },
    async (request, reply) => {
      const { board } = request.params;
      const xml = renderJobFeed(board, await loadFeedJobs(ctx.db, board), request.query.companyId);
      return reply.type('application/xml; charset=utf-8').send(xml);
    },
  );
};
