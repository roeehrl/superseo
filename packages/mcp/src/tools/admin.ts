/** The one workflow tool of the admin server. Others come when the admin app's common jobs are known. */
import { z } from 'zod';
import { ok } from '../answers.ts';
import { gaps, gather, refusedWhole } from '../compose.ts';
import { showFor } from '../show.ts';
import { defineTool, sizeFields, type Tool } from '../tool.ts';

export const adminWorkTools: readonly Tool[] = [
  defineTool({
    name: 'overview',
    title: 'Where the platform stands',
    effect: 'read',
    outward: false,
    operations: [
      'mcp.whoami',
      'customer.list',
      'job.list',
      'kill.list',
      'abuse.list',
      'review.list',
      'approval.list',
    ],
    description:
      'Start here. Returns who you act for and your level, the customers with their state and health, the queues and the failed jobs, which kill switches are on, the sending that needs a look, the proposals to review, and the requests that wait for the platform owner.',
    input: z.strictObject({ ...sizeFields }),
    async run(run) {
      const brief = { limit: 20 };
      const found = await gather(run, {
        you: () => run.admin('mcp.whoami', {}),
        customers: () => run.admin('customer.list', brief),
        jobs: () => run.admin('job.list', brief),
        kill_switches: () => run.admin('kill.list', {}),
        abuse: () => run.admin('abuse.list', brief),
        reviews: () => run.admin('review.list', brief),
        approvals: () => run.admin('approval.list', { states: ['pending'], ...brief }),
      });
      const refused = refusedWhole(found);
      if (refused !== undefined) return { answer: refused };
      const show = showFor('admin', run.host.origin, { result: { screen: 'AdminOperations', params: {} } });
      return {
        answer: ok(
          { ...found.data, ...gaps(found) },
          { ...found.extras, ...(show === undefined ? {} : { show }) },
        ),
      };
    },
  }),
];
