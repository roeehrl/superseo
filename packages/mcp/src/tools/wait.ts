/** Waiting and watching, on both servers. Chapter 01 section 8. */
import type { events } from '@superseo/api-contract/manifest/events';
import type { Server } from '@superseo/api-contract/ops';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { ok } from '../answers.ts';
import { dataOf, extrasOf } from '../compose.ts';
import {
  adminFollowed,
  type Followed,
  hold,
  leavingText,
  longestHoldSeconds,
  mainFollowed,
  untilWords,
} from '../follow.ts';
import { showFor } from '../show.ts';
import { defineTool, sizeFields, type Tool } from '../tool.ts';

type EventName = (typeof events)[number]['key'];

/**
 * What a watch returns unless it asks for something else. Chapter 01 section 8: runs finished, approvals
 * asked and given, items released under a standing approval, a standing approval that paused itself,
 * decisions taken by default, hand-offs, alerts, replies from leads and new opportunities.
 */
export const watchedEvents = [
  'run.done',
  'run.failed',
  'run.stopped_budget',
  'run.stopped',
  'approval.requested',
  'approval.approved',
  'approval.sent_back',
  'approval.cancelled',
  'approval.expired',
  'approval.void',
  'standing.released',
  'standing.paused',
  'standing.ending_soon',
  'standing.ended',
  'decision.defaulted',
  'handoff.opened',
  'handoff.returned',
  'handoff.lapsed',
  'runway.low',
  'pause.started',
  'pause.ended',
  'connection.degraded',
  'connection.lost',
  'mailbox.paused_itself',
  'mailbox.access_lost',
  'sequence.paused_itself',
  'webhook.paused_itself',
  'placement.removed',
  'product.learning_failed',
  'product.profile_proposed',
  'product.plan_proposed',
  'lead.replied',
  'thread.needs_reading',
  'opportunity.found',
] as const satisfies readonly EventName[];

/** What an agent is told that has fallen behind the kept window. Chapter 01 section 8. */
export const missedText = 'missed: read the state again';

const secondsField = (standard: number) =>
  z
    .int()
    .min(0)
    .max(longestHoldSeconds)
    .default(standard)
    .describe(`How long to hold the call, in seconds. ${longestHoldSeconds} at most.`);

const kindsFor = (server: Server): Readonly<Record<string, Followed>> =>
  server === 'admin' ? adminFollowed : mainFollowed;

export function waitTools(server: Server): readonly Tool[] {
  const admin = server === 'admin';
  const kinds = kindsFor(server);
  const names = Object.keys(kinds) as [string, ...string[]];
  return [
    defineTool({
      name: 'wait',
      title: 'Wait for a result',
      effect: 'read',
      outward: false,
      // The events come from the hub, which `event.list` reads too. The admin registry has no such line.
      operations: admin
        ? ['approval.get', 'job.get']
        : ['event.list', 'run.get', 'approval.get', 'standing.get', 'browser.session_get', 'file.get'],
      description: admin
        ? 'Holds the call until a request for approval or a job has settled, and returns its state. "settled": false means that it goes on: call again with the "cursor" of the answer.'
        : 'Holds the call until a run, a job, an approval, a standing approval or a hand-off has settled, and returns its state, its result and the last progress lines. Use it in place of asking again and again. "settled": false means that the work goes on: call again with the "cursor" of the answer. A wait for a person never holds other work, so go on with something else when an approval or a hand-off takes long.',
      input: z.strictObject({
        kind: z
          .enum(names)
          .describe(
            admin
              ? 'What the id is of: a request for approval, or a job.'
              : 'What the id is of. "handoff": the id of the browser session that waits for a person. "job": the id of the file that an export or another job makes.',
          ),
        id: z.string().min(1).max(100).describe('The id that the starting call answered with.'),
        ...(admin
          ? {
              org_id: idSchema
                .optional()
                .describe(
                  'The organization of the job, which its access log is told by. Leave it out for a job of the platform.',
                ),
            }
          : {}),
        until: z
          .enum(untilWords)
          .default('settled')
          .describe(
            `"settled": a decision was taken or the work is over.${
              admin ? '' : ' An item that was released by itself has settled when it left or was stopped.'
            } "end": nothing changes it any more, so an approved item has also left.`,
          ),
        cursor: z
          .int()
          .min(0)
          .optional()
          .describe('"event" of the starting call, or "cursor" of the wait before. Left out: from now.'),
        seconds: secondsField(longestHoldSeconds),
        ...sizeFields,
      }),
      async run(run, input) {
        const { kind, id, until, cursor, seconds } = input;
        const orgId = 'org_id' in input && typeof input.org_id === 'string' ? input.org_id : undefined;
        const followed = kinds[kind];
        if (followed === undefined) throw new Error(`Nothing follows ${kind}`);
        const held = await hold(run, { kind, followed, id, orgId, until, cursor, seconds });
        const leaving = admin ? undefined : leavingText(kind, held);
        const again = `Still waiting. Call ${run.tool} again with "cursor": ${held.cursor}.`;
        const show =
          held.answer.show ??
          (followed.while === undefined
            ? undefined
            : showFor(server, run.host.origin, {
                [held.settled ? 'result' : 'while']: followed.while(id),
              }));
        return {
          answer: ok(
            {
              kind,
              id,
              state: held.state,
              settled: held.settled,
              cursor: held.cursor,
              ...(held.settled ? {} : { text: leaving === undefined ? again : `${again} ${leaving}` }),
              progress: held.progress,
              record: dataOf(held.answer),
            },
            { ...extrasOf([held.answer]), ...(show === undefined ? {} : { show }) },
          ),
        };
      },
    }),
    defineTool({
      name: 'watch',
      title: 'Watch what happens',
      effect: 'read',
      outward: false,
      // It reads the hub, which is what these lines read, and holds the call as no operation can. The admin
      // registry has no line for the events.
      operations: admin ? [] : ['event.cursor_get', 'event.list'],
      description: `Returns what happened after a cursor, first to last, and the cursor to go on from. It answers at once when something is there, and else holds the call until something happens or the time is over. ${
        admin
          ? 'Without "org_id" it reads the platform\'s own events, and with it those of one customer: ids, names and states, never content.'
          : 'Left to itself it returns runs that finished, approvals asked and given, items that left by themselves, a standing approval that paused itself, decisions taken by default, hand-offs, alerts, replies from leads and new opportunities.'
      } "missed": the cursor is older than the 14 days that are kept, so read the state again.`,
      input: z.strictObject({
        cursor: z.int().min(0).optional().describe('"cursor" of the answer before. Left out: from now on.'),
        names: z
          .array(z.string().regex(/^[a-z_]+\.([a-z_]+|\*)$/))
          .min(1)
          .max(50)
          .optional()
          .describe('Only these events, such as "run.done", or "approval.*" for a whole record.'),
        everything: z.boolean().default(admin).describe('Every event, and not only those worth telling.'),
        record: z
          .strictObject({ kind: z.string().max(60), id: z.string().max(100) })
          .optional()
          .describe('Only events of this one record, such as { "kind": "run", "id": "..." }.'),
        product_id: z.uuid().optional().describe('Only events of this product.'),
        ...(admin
          ? {
              org_id: z
                .uuid()
                .optional()
                .describe('The customer whose events to read. Left out: the platform.'),
            }
          : {}),
        limit: z.int().min(1).max(200).default(50),
        seconds: secondsField(20),
        ...sizeFields,
      }),
      async run(run, input) {
        const { cursor, names, everything, record, product_id, limit, seconds } = input;
        const orgId = 'org_id' in input && typeof input.org_id === 'string' ? input.org_id : null;
        const page = await run.host.hub.watch(orgId, {
          after: cursor,
          names: names ?? (everything || record !== undefined ? undefined : watchedEvents),
          records: record === undefined ? undefined : [record],
          productId: product_id,
          limit,
          forMs: seconds * 1000,
          signal: run.signal,
        });
        const again = `Call ${run.tool} again with this cursor.`;
        return {
          answer: ok({
            ...(page.missed ? { missed: true } : {}),
            events: page.events.map(short),
            cursor: page.cursor,
            ...(page.more ? { more: true } : {}),
            ...(page.missed
              ? { text: missedText }
              : page.events.length === 0
                ? { text: `Nothing yet. ${again}` }
                : {}),
          }),
        };
      },
    }),
  ];
}

/** An event without the fields that say nothing. */
const short = (event: object): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(event).flatMap(([key, value]) => {
      if (value === null || (typeof value === 'object' && Object.keys(value).length === 0)) return [];
      return [[key, key === 'by' ? short(value) : value]];
    }),
  );
