/** Layer 2 of the main server: the common work, each in one call. Chapter 20 section 7. */
import { type CheckOutcome, checkOutcomes } from '@superseo/api-contract/manifest/guardrails';
import { nearestPath, RefusedError, refuse } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { ok, refusedWith, type ToolResult } from '../answers.ts';
import { dataOf, everyPage, extrasOf, gaps, gather, refusedWhole, whole } from '../compose.ts';
import { hold, longestHoldSeconds, mainFollowed } from '../follow.ts';
import { at, isFields, listAt, textAt } from '../read.ts';
import { showFor } from '../show.ts';
import { defineTool, given, keyField, sizeFields, type Tool, type ToolRun } from '../tool.ts';

const show = (run: ToolRun, targets: Parameters<typeof showFor>[2]) => {
  const shown = showFor('main', run.host.origin, targets);
  return shown === undefined ? {} : { show: shown };
};

/** The show of an operation's answer, or one that the tool makes where the operation names no screen. */
const showOf = (answer: Answer<unknown>) => (answer.show === undefined ? {} : { show: answer.show });

/** What the answer of a change says of the change itself. */
const actOf = ({ event, replayed }: Answer<unknown>) => given({ event, replayed });

const invalid = (field: string, text: string): ToolResult => ({
  answer: refusedWith(refuse.invalid(field, text)),
});

const productField = z.uuid().describe('The product. The overview lists the products with their ids.');

const overview = defineTool({
  name: 'overview',
  title: 'Where things stand',
  effect: 'read',
  outward: false,
  operations: [
    'mcp.whoami',
    'org.get',
    'product.list',
    'run.list',
    'queue.runway_get',
    'approval.list',
    'decision.list',
    'browser.handoff_list',
    'standing.list',
    'queue.get',
  ],
  description:
    "Start here. Returns who you act for, the organization, your level, the products, what is running, until when the platform runs alone and what stops first, what waits for a person, what may leave by itself, and today's queue in brief.",
  input: z.strictObject({ ...sizeFields }),
  async run(run) {
    const brief = { limit: 20 };
    const found = await gather(run, {
      you: () => run.main('mcp.whoami', {}),
      organization: () => run.main('org.get', {}),
      products: () => run.main('product.list', brief),
      running: () => run.main('run.list', { states: ['queued', 'running', 'waiting'], ...brief }),
      runs_alone: () => run.main('queue.runway_get', {}),
      approvals: () => run.main('approval.list', { states: ['pending'], ...brief }),
      decisions: () => run.main('decision.list', { state: 'waiting', ...brief }),
      handoffs: () => run.main('browser.handoff_list', {}),
      standing_approvals: () => run.main('standing.list', { states: ['active', 'paused'], ...brief }),
      queue: () => run.main('queue.get', {}),
    });
    const refused = refusedWhole(found);
    if (refused !== undefined) return { answer: refused };
    const { you, organization, products, running, runs_alone, standing_approvals, queue, ...waits } =
      found.data;
    return {
      answer: ok(
        {
          you,
          organization,
          products,
          running,
          runs_alone,
          waits_for_a_person: waits,
          may_leave_by_itself: standing_approvals,
          queue: inBrief(queue),
          ...gaps(found),
        },
        { ...found.extras, ...show(run, { result: { screen: 'Main', params: {} } }) },
      ),
    };
  },
});

/** What an entry of the queue is and how it goes on. The queue tool has each one whole. */
const briefFields = [
  'id',
  'what',
  'title',
  'state',
  'kind',
  'group',
  'queue_group',
  'route',
  'optional',
  'product_id',
  'task_id',
  'draft_id',
  'minutes',
  'due_date',
];

/** The queue as a list of what to do. */
function inBrief(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inBrief);
  if (!isFields(value)) return value;
  if (typeof value.id === 'string' && typeof value.title === 'string') {
    const kept = Object.fromEntries(
      briefFields.filter((key) => value[key] != null).map((key) => [key, value[key]]),
    );
    return {
      ...kept,
      ...given({ approval_id: textAt(value, 'approval.id'), handoff_id: textAt(value, 'handoff.id') }),
    };
  }
  return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, inBrief(held)]));
}

/** How each kind of entry that is no task is settled, and by whom. */
const settledBy = {
  approval: {
    read: 'approval.get',
    text: 'Only the person can say yes, on the page of the request. superseo_wait tells when they have.',
  },
  handoff: {
    read: 'browser.session_get',
    text: 'Only the person can take the browser session over, on its page. superseo_wait tells when they have.',
  },
  question: {
    operation: 'product.question_answer',
    text: "Ask the person and send their answer, with the product and the question's id. Nothing else waits for it.",
  },
  gate: {
    operation: 'task.gate_check',
    text: 'Ask the person what they see, and send it in "answers" with the task and the gate. The task is held until then.',
  },
} as const;

const entriesOf = (data: unknown, name: 'tasks' | 'others') =>
  (listAt(data, 'groups') ?? []).flatMap((group) => {
    const about = { group: textAt(group, 'key'), optional: at(group, 'optional') === true };
    return (listAt(group, name) ?? []).filter(isFields).map((entry) => ({ entry, about }));
  });

const queue = defineTool({
  name: 'queue',
  title: "Today's queue",
  effect: 'read',
  outward: false,
  operations: ['queue.get', 'task.get', 'draft.get', 'venue.get'],
  description:
    "Returns today's tasks for the person, each with its draft or brief, the rules of its place and its link, and what waits for the person and is no task: requests for a yes, browser sessions to take over, open questions and gates. By-hand tasks are optional work: no task in the queue stops the rest of the platform.",
  input: z.strictObject({
    task_id: z.uuid().optional().describe('Only this task, whatever its day.'),
    limit: z.int().min(1).max(8).default(5).describe('How many tasks to return whole.'),
    skip: z.int().min(0).default(0).describe('How many tasks of the queue to pass over, for the next ones.'),
    ...sizeFields,
  }),
  async run(run, { task_id, limit, skip }) {
    let ids = task_id === undefined ? [] : [task_id];
    let total: number | undefined;
    let others: Record<string, unknown> = {};
    if (task_id === undefined) {
      const today = await wholeQueue(run);
      if (today.status !== 'ok') return { answer: today };
      const all = entriesOf(dataOf(today), 'tasks').flatMap(({ entry }) => textAt(entry, 'id') ?? []);
      others = othersOf(dataOf(today));
      total = all.length;
      ids = all.slice(skip, skip + limit);
    }
    const tasks = await Promise.all(ids.map((id) => taskWhole(run, id)));
    const [only] = tasks;
    if (task_id !== undefined && only?.refused !== undefined) return { answer: only.refused };
    const next = skip + ids.length;
    return {
      answer: ok(
        {
          tasks: tasks.map((task) => task.data),
          ...(total === undefined ? {} : { total, ...(next < total ? { next_skip: next } : {}), ...others }),
        },
        {
          ...extrasOf(tasks.map((task) => task.extras as Answer<unknown>)),
          ...show(run, { result: { screen: 'Main', params: {} } }),
        },
      ),
    };
  },
});

/** `queue.get` with all its parts, so that no group is cut off its end. */
const wholeQueue = (run: ToolRun) => everyPage((_page, options) => run.main('queue.get', {}, options));

/** What waits for the person and is no task, with a count of each kind and the way to settle the kinds that are there. */
function othersOf(data: unknown) {
  const others = entriesOf(data, 'others').map(({ entry, about }) => ({ ...entry, ...about }));
  const counts: Partial<Record<keyof typeof settledBy, number>> = {};
  for (const one of others) {
    const what = textAt(one, 'what') as keyof typeof settledBy;
    counts[what] = (counts[what] ?? 0) + 1;
  }
  return {
    others,
    others_total: { all: others.length, ...counts },
    settled_by: Object.fromEntries(Object.entries(settledBy).filter(([what]) => what in counts)),
  };
}

async function taskWhole(run: ToolRun, id: string) {
  const task = await run.main('task.get', { task_id: id });
  if (task.status === 'refused') return { data: { id, missing: task.refusal }, extras: {}, refused: task };
  const data = dataOf(task);
  const draftId = textAt(data, 'draft_id', 'task.draft_id', 'draft.id');
  const venueId = textAt(data, 'venue_id', 'task.venue_id', 'venue.id');
  const found = await gather(run, {
    ...(draftId === undefined ? {} : { draft: () => run.main('draft.get', { draft_id: draftId }) }),
    ...(venueId === undefined ? {} : { venue: () => run.main('venue.get', { venue_id: venueId }) }),
  } as Record<'draft' | 'venue', () => Promise<Answer<unknown>>>);
  return {
    data: {
      task: data,
      ...found.data,
      ...gaps(found),
      ...(task.show?.link === undefined ? {} : { link: task.show.link }),
    },
    extras: extrasOf([task, found.extras as Answer<unknown>]),
    refused: undefined,
  };
}

const productRegister = defineTool({
  name: 'product_register',
  title: 'Register a product',
  effect: 'write',
  outward: true,
  operations: ['product.register', 'source.add'],
  description:
    'Registers a product from its links and starts the run that reads them: the site, a store listing, a repository, documents. The answer holds the run, which superseo_wait follows. The profile it proposes is then for the person to confirm.',
  input: z.strictObject({
    name: z.string().trim().min(1).max(120).describe('The name of the product, as its owner writes it.'),
    links: z
      .array(z.url().max(2000))
      .min(1)
      .max(10)
      .describe('Its public links. The first is the main one, usually the site.'),
    note: z
      .string()
      .trim()
      .min(1)
      .max(4000)
      .optional()
      .describe(
        "What the links do not say, for the Learner. It is taken as the person's word, and no fact rests on it.",
      ),
    ...keyField,
    ...sizeFields,
  }),
  async run(run, { name, links, note }) {
    const [first, ...others] = links;
    // The input has at least one.
    if (first === undefined) throw new Error('A product is registered from a link');
    const registered = await run.main('product.register', {
      name,
      links: [first],
      ...(note === undefined ? {} : { note }),
    });
    const productId = textAt(dataOf(registered), 'product_id', 'id', 'product.id');
    if (registered.status !== 'ok' || productId === undefined) return { answer: registered };
    const added: { url: string; source?: unknown; refusal?: unknown }[] = [];
    // One after the other: each joins the run that the product started with.
    for (const [index, url] of others.entries()) {
      const answer = await run.main(
        'source.add',
        { product_id: productId, url },
        { step: `source-${index}` },
      );
      added.push(
        answer.status === 'refused' ? { url, refusal: answer.refusal } : { url, source: dataOf(answer) },
      );
    }
    return {
      answer: ok(
        { product: dataOf(registered), ...(added.length === 0 ? {} : { links_added: added }) },
        {
          ...showOf(registered),
          ...actOf(registered),
        },
      ),
    };
  },
});

const guide = defineTool({
  name: 'guide',
  title: 'The rules for writing',
  effect: 'read',
  outward: false,
  operations: ['venue.get', 'fact.list', 'fact.never_say_list', 'knowledge.search', 'mcp.operation_get'],
  description:
    'Read this before you write anything for a product. Returns the rules of the place, whether text may be written for it at all, the fact sheet, what must never be said, what is known to work, and the allowed values of a saved draft.',
  input: z.strictObject({
    product_id: productField,
    venue_id: z
      .uuid()
      .optional()
      .describe('The place the text is for. Without it no rules of a place are returned.'),
    words: z.string().max(200).optional().describe('What the text is about, to find what is known on it.'),
    ...sizeFields,
  }),
  async run(run, { product_id, venue_id, words }) {
    const reads: Record<string, () => Promise<Answer<unknown>>> = {
      ...(venue_id === undefined ? {} : { place: () => run.main('venue.get', { venue_id }) }),
      // All of both: a word that must not be said and is not shown would be said.
      facts: () =>
        everyPage((page, options) =>
          run.main('fact.list', { product_id, states: ['confirmed'], limit: 100, ...page }, options),
        ),
      never_say: () =>
        everyPage((page, options) =>
          run.main(
            'fact.never_say_list',
            { product_id, states: ['confirmed'], limit: 100, ...page },
            options,
          ),
        ),
      ...(words === undefined && venue_id === undefined
        ? {}
        : {
            known: () =>
              run.main('knowledge.search', given({ product_id, venue_id, words: words ?? '', limit: 10 })),
          }),
      allowed_values: () => run.main('mcp.operation_get', { name: 'draft.save' }),
    };
    const found = await gather(run, reads);
    const refused = refusedWhole(found);
    if (refused !== undefined) return { answer: refused };
    return {
      answer: ok(
        {
          rules: [
            'Say only what the facts hold. A claim with no confirmed fact behind it is flagged.',
            'Never use what is on the never-say list, in any form.',
            'On a place that is "Brief only" a text is refused: give facts, structure and timing.',
            'On a place that is "Assisted draft" a person writes the final words, and yours are a suggestion.',
            'After a release that waits for a person, use superseo_wait. If your client cannot hold a call, look at superseo_overview later.',
            'When an item is released, tell the person what leaves, when, and under which standing approval, and that approval.cancel stops it until then.',
          ],
          ...found.data,
          ...gaps(found),
        },
        {
          ...found.extras,
          ...show(run, {
            result:
              venue_id === undefined
                ? { screen: 'Products', params: {} }
                : { screen: 'VenueDetail', params: { venue: venue_id } },
          }),
        },
      ),
    };
  },
});

const passed: CheckOutcome = 'pass';
const outcomesKnown: ReadonlySet<string> = new Set(checkOutcomes.map(({ key }) => key));

/**
 * What stands against a text, from the answer of a dry run: each problem it lists, and each check that is not
 * a pass. A check that could not run, or whose result is no word of chapter 23, is one of them: nothing that
 * was not checked counts as clean (23 sections 1 and 21).
 */
function problemsIn(data: unknown): readonly unknown[] {
  const listed = listAt(data, 'problems', 'flags');
  const checks = listAt(data, 'checks', 'results', 'items');
  if (listed === undefined && checks === undefined) {
    throw new Error('draft.check answered neither problems nor checks');
  }
  const named = new Set((listed ?? []).map((problem) => textAt(problem, 'check')));
  const open = (checks ?? []).flatMap((check) => {
    const outcome = textAt(check, 'state', 'result', 'outcome') ?? '';
    const name = textAt(check, 'check', 'key', 'name');
    if (outcome === passed || (name !== undefined && named.has(name))) return [];
    const ran = outcomesKnown.has(outcome) && outcome !== 'not_run';
    return [ran ? check : { ...(isFields(check) ? check : { check }), reason: 'could not run' }];
  });
  return [...(listed ?? []), ...open];
}

const draftSave = defineTool({
  name: 'draft_save',
  title: 'Check and save a draft',
  effect: 'write',
  outward: false,
  operations: ['draft.check', 'draft.save'],
  description:
    'Checks a text without a model first, and saves it as a new version when nothing is wrong. When something is wrong it saves nothing and returns the problems with the words they point at: correct the text and call again. A saved version then goes through all eight checks. Read superseo_guide before you write.',
  input: z.strictObject({
    draft_id: z.uuid().optional().describe('The draft that gets a new version. Left out: a new draft.'),
    task_id: z.uuid().optional().describe('The task that the text is for.'),
    product_id: z.uuid().optional().describe('Needed for a new draft that has no task.'),
    venue_id: z.uuid().optional().describe('The place it is for. Needed for a new draft that has no task.'),
    title: z.string().max(300).optional(),
    body: z.string().max(100_000).optional().describe('The text, exactly as it would go out.'),
    fields: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('The named fields of a listing or a form, in place of one text.'),
    language: z.string().min(2).max(35).optional().describe('The language of the text, such as "en".'),
    note: z.string().max(1000).optional().describe('What you changed and why, for the person who reads it.'),
    dry_run: z.boolean().default(false).describe('Only check. Nothing is saved, whatever the result.'),
    save_with_problems: z
      .boolean()
      .default(false)
      .describe('Save although the check found problems. The version is then flagged, and a person decides.'),
    ...keyField,
    ...sizeFields,
  }),
  async run(run, input) {
    const { draft_id, task_id, product_id, venue_id, title, body, fields, language, note } = input;
    if (body === undefined && fields === undefined) return invalid('body', 'Give "body" or "fields".');
    if (
      draft_id === undefined &&
      task_id === undefined &&
      (product_id === undefined || venue_id === undefined)
    ) {
      return invalid('draft_id', 'Give "draft_id", or "task_id", or both "product_id" and "venue_id".');
    }
    const text = given({ draft_id, task_id, product_id, venue_id, title, body, fields, language });
    const checked = await run.main('draft.check', text);
    if (checked.status === 'refused') return { answer: checked };
    const problems = problemsIn(dataOf(checked));
    if (input.dry_run || (problems.length > 0 && !input.save_with_problems)) {
      return {
        answer: ok(
          {
            saved: false,
            problems,
            check: dataOf(checked),
            text:
              problems.length === 0
                ? 'The check found nothing. Call again without "dry_run" to save it.'
                : 'Nothing is saved. Correct what the problems name, and call again. Where a check could not run, try again later.',
          },
          { ...extrasOf([checked]), ...showOf(checked) },
        ),
      };
    }
    const saved = await run.main('draft.save', { ...text, ...given({ note }) });
    if (saved.status !== 'ok') return { answer: saved };
    return {
      answer: {
        ...saved,
        data: {
          saved: true,
          problems,
          draft: saved.data,
          text: 'All eight checks run on the saved version now. superseo_release_request asks for its release when it is ready.',
        },
      },
    };
  },
});

const releaseRoutes = ['api', 'browser', 'pull_request'] as const;

/**
 * In the set for a public directory nothing goes out through the browser. A draft then names its route: left
 * out, the platform chooses one, and that could be the browser. Chapter 01 section 6.
 */
const releaseTool = (directory: boolean) =>
  defineTool({
    name: 'release_request',
    title: 'Ask for a release',
    effect: 'act',
    outward: true,
    operations: [
      'approval.request',
      'outreach.sequence_preview',
      'outreach.sequence_start',
      'outreach.note_send',
      'thread.reply_send',
    ],
    description:
      'Asks for the release of one ready item: a draft, a sequence, a single note by email, or an answer to a reply. Call it when the person wants it to go out. It answers "released", with the standing approval it left under and when it leaves, or "pending_approval", with the link where a person decides. Text that you wrote yourself always waits for a person. Never repeat it to get another answer: wait with superseo_wait.',
    input: z.strictObject({
      what: z.enum(['draft', 'sequence', 'note', 'reply']),
      draft_version_id: z
        .uuid()
        .optional()
        .describe(
          'For a draft, a note and a reply: the exact version, as superseo_draft_save or draft.get gave it.',
        ),
      account_id: z.uuid().optional().describe('For a draft: the account it goes out from.'),
      route: z
        .enum(directory ? releaseRoutes.filter((route) => route !== 'browser') : releaseRoutes)
        .optional()
        .describe(
          directory ? 'For a draft: how it goes out. A draft needs it.' : 'For a draft: how it goes out.',
        ),
      sequence_id: z.uuid().optional().describe('For a sequence.'),
      thread_id: z.uuid().optional().describe('For a reply: the thread it answers.'),
      note: z
        .string()
        .max(1000)
        .optional()
        .describe('Why, in your words. The person sees it apart from the text.'),
      ...keyField,
      ...sizeFields,
    }),
    async run(run, input) {
      const { what, draft_version_id, account_id, route, sequence_id, thread_id, note } = input;
      if (what === 'sequence') {
        if (sequence_id === undefined) return invalid('sequence_id', 'A sequence needs "sequence_id".');
        const preview = await run.main('outreach.sequence_preview', { sequence_id }, whole);
        if (preview.status === 'refused') return { answer: preview };
        const seen = dataOf(preview);
        const fingerprint = textAt(seen, 'fingerprint', 'payload.fingerprint');
        const started = await run.main('outreach.sequence_start', {
          sequence_id,
          ...given({ fingerprint, note }),
        });
        return { answer: { ...started, ...extrasOf([started, preview]) } };
      }
      if (draft_version_id === undefined) {
        return invalid('draft_version_id', `A ${what} needs "draft_version_id".`);
      }
      if (what === 'draft') {
        if (directory && route === undefined) {
          return invalid(
            'route',
            `Say how it goes out: "api" or "pull_request". What goes out through a browser session is asked for in the app: ${new URL(nearestPath('main', 'Approvals') ?? '/', run.host.origin).href}`,
          );
        }
        const item = { draft_version_id, ...given({ account_id, route, note }) };
        return { answer: await run.main('approval.request', item) };
      }
      if (what === 'note') {
        return {
          answer: await run.main('outreach.note_send', { draft_version_id, ...given({ note }) }),
        };
      }
      if (thread_id === undefined) return invalid('thread_id', 'A reply needs "thread_id".');
      return {
        answer: await run.main('thread.reply_send', { thread_id, draft_version_id, ...given({ note }) }),
      };
    },
  });

const releaseRequest = releaseTool(false);
export const releaseInDirectory = releaseTool(true);

const placementRecord = defineTool({
  name: 'placement_record',
  title: 'Record a post made by hand',
  effect: 'write',
  outward: false,
  operations: ['placement.record', 'link.get'],
  description:
    'Records that the person posted something by hand, with its address, so that the platform checks that it is live and counts what it brings. Call it only when the person says that they posted it.',
  input: z.strictObject({
    task_id: z.uuid().optional().describe('The task of the queue that this closes.'),
    draft_id: z.uuid().optional().describe('The draft or the brief it was made from.'),
    venue_id: z.uuid().optional().describe('The place. Needed without a task.'),
    product_id: z.uuid().optional().describe('The product. Needed without a task.'),
    url: z.url().max(2000).describe('The public address of the post.'),
    posted_at: z.iso.datetime().optional().describe('When it was posted. Left out: now.'),
    link_id: z
      .uuid()
      .optional()
      .describe('The tagged link in the post, if you know it. Its record is returned.'),
    ...keyField,
    ...sizeFields,
  }),
  async run(run, { link_id, task_id, venue_id, product_id, draft_id, url, posted_at }) {
    if (task_id === undefined && (venue_id === undefined || product_id === undefined)) {
      return invalid('task_id', 'Give "task_id", or both "venue_id" and "product_id".');
    }
    const recorded = await run.main('placement.record', {
      url,
      ...given({ task_id, venue_id, product_id, draft_id, posted_at }),
    });
    if (recorded.status !== 'ok') return { answer: recorded };
    const linkId = link_id ?? textAt(recorded.data, 'link_id', 'placement.link_id', 'link.id');
    if (linkId === undefined) return { answer: recorded };
    const found = await gather(run, { link: () => run.main('link.get', { link_id: linkId }) });
    return {
      answer: {
        ...recorded,
        ...extrasOf([recorded, found.extras as Answer<unknown>]),
        data: { placement: recorded.data, ...found.data, ...gaps(found) },
      },
    };
  },
});

/** How many parts of a long thread are read for a reply, after the first. */
const partsRead = 3;

/** What the agents wrote in this run. The newest messages of a long thread stand in one of its last parts. */
async function repliesOf(run: ToolRun, threadId: string, runId: string) {
  const read = (part?: number) =>
    run.main('chat.thread_get', { thread_id: threadId }, { ...whole, ...given({ part }) });
  const inside = (answer: Answer<unknown>) =>
    (listAt(dataOf(answer), 'messages', 'items', 'messages.items') ?? []).filter(
      (entry) => textAt(entry, 'run_id') === runId && textAt(entry, 'author') !== 'person',
    );
  let thread = await read();
  let replies = inside(thread);
  const parts = thread.part?.of ?? 1;
  for (let part = parts; replies.length === 0 && part > Math.max(1, parts - partsRead); part -= 1) {
    thread = await read(part);
    replies = inside(thread);
  }
  return { thread, replies, whole: parts <= partsRead + 1 };
}

const ask = defineTool({
  name: 'ask',
  title: "Ask the platform's own agents",
  effect: 'write',
  outward: true,
  operations: ['chat.thread_open', 'chat.send', 'event.list', 'run.get', 'chat.thread_get'],
  description:
    'Sends a message to the orchestrator, which knows the whole organization, or to the supervisor of one product, and returns the reply. They can plan and start work, so this is the way to hand over something larger. When the reply takes longer than the call is held, the answer holds the run to wait for.',
  input: z.strictObject({
    message: z.string().trim().min(1).max(20_000),
    to: z
      .enum(['orchestrator', 'supervisor'])
      .optional()
      .describe('Left out: the supervisor when a product is named, and else the orchestrator.'),
    product_id: z.uuid().optional().describe('The product, for its supervisor.'),
    thread_id: z.uuid().optional().describe('Go on in this thread. The answer before gave its id.'),
    about: z
      .strictObject({ kind: z.string().max(60), id: z.uuid() })
      .optional()
      .describe('The record the thread is about, such as { "kind": "draft", "id": "..." }.'),
    seconds: z.int().min(0).max(longestHoldSeconds).default(longestHoldSeconds),
    ...keyField,
    ...sizeFields,
  }),
  async run(run, { message, to, product_id, thread_id, about, seconds }) {
    const agent = to ?? (product_id === undefined ? 'orchestrator' : 'supervisor');
    if (thread_id === undefined && agent === 'supervisor' && product_id === undefined) {
      return invalid('product_id', 'A supervisor belongs to one product: give "product_id".');
    }
    let threadId = thread_id;
    if (threadId === undefined) {
      const opened = await run.main(
        'chat.thread_open',
        { agent_type: agent, ...given({ product_id, anchor_kind: about?.kind, anchor_id: about?.id }) },
        { step: 'open' },
      );
      if (opened.status !== 'ok') return { answer: opened };
      threadId = textAt(opened.data, 'thread_id', 'id', 'thread.id');
      if (threadId === undefined) throw new Error('chat.thread_open answered no thread');
    }
    const sent = await run.main('chat.send', { thread_id: threadId, body: message }, { step: 'send' });
    if (sent.status !== 'ok') return { answer: sent };
    const runId = textAt(sent.data, 'run_id', 'run.id');
    if (runId === undefined) throw new Error('chat.send answered no run');
    const held = await hold(run, {
      kind: 'run',
      followed: mainFollowed.run,
      id: runId,
      until: 'settled',
      seconds,
      cursor: sent.event,
    }).catch((error: unknown) => {
      // The message is on its way: that it cannot be waited for here is no refusal of it.
      if (error instanceof RefusedError) return error;
      throw error;
    });
    const runScreen = { screen: 'RunDetail', params: { run: runId } };
    const chats = show(run, {
      while: runScreen,
      result: { screen: 'Chats', params: { thread: threadId } },
    });
    if (held instanceof RefusedError || !held.settled) {
      const cursor = held instanceof RefusedError ? sent.event : held.cursor;
      return {
        answer: ok(
          {
            thread_id: threadId,
            run_id: runId,
            settled: false,
            ...(cursor === undefined ? {} : { cursor }),
            ...(held instanceof RefusedError ? { wait: held.refusal } : { state: held.state }),
            text: `The message is sent and the reply is on its way. Call ${run.named('wait')} with "kind": "run" and this run, then read chat.thread_get.`,
          },
          { ...actOf(sent), ...chats },
        ),
      };
    }
    const { thread, replies, whole: readWhole } = await repliesOf(run, threadId, runId);
    const aboutRun = { thread_id: threadId, run_id: runId, settled: true, state: held.state };
    const extras = { ...extrasOf([thread]), ...actOf(sent) };
    if (thread.status === 'refused') {
      const text = 'The run has ended, and its thread cannot be read here.';
      return {
        answer: ok(
          { ...aboutRun, reply: [], missing: { thread: thread.refusal }, text },
          { ...extras, ...chats },
        ),
      };
    }
    if (replies.length === 0 && !readWhole) {
      const text = 'The run has ended. Its thread is too long to find the reply here: read chat.thread_get.';
      return { answer: ok({ ...aboutRun, reply: [], text }, { ...extras, ...chats }) };
    }
    if (replies.length === 0) {
      const reason = textAt(dataOf(held.answer), 'state_reason', 'run.state_reason');
      return {
        answer: ok(
          {
            ...aboutRun,
            ...(reason === undefined ? {} : { reason }),
            reply: [],
            text: `The run ended without a reply. ${run.named('trace')} shows why.`,
          },
          { ...extras, ...show(run, { result: runScreen }) },
        ),
      };
    }
    return { answer: ok({ ...aboutRun, reply: replies }, { ...extras, ...chats }) };
  },
});

const trace = defineTool({
  name: 'trace',
  title: 'What a run did',
  effect: 'read',
  outward: false,
  operations: ['run.get', 'run.step_get'],
  description:
    'Returns a run as a compact tree of its steps: what each did, its state, its cost and why it failed. With "step" it returns that one step with its content, as far as the organization\'s level lets you see it.',
  input: z.strictObject({
    run_id: z.uuid(),
    step: z.int().min(0).optional().describe('The number of one step, from the tree.'),
    ...sizeFields,
  }),
  async run(run, { run_id, step }) {
    if (step !== undefined) {
      return { answer: await run.main('run.step_get', { run_id, seq: step }, run.size), cut: true };
    }
    const found = await run.main('run.get', { run_id }, whole);
    if (found.status !== 'ok') return { answer: found };
    return { answer: { ...found, data: compact(found.data) } };
  },
});

const stepFields = [
  'seq',
  'kind',
  'name',
  'operation',
  'state',
  'failed_reason',
  'waits_for',
  'cost_micros',
  'duration_ms',
  'child_run_id',
  'summary',
];

/** Each step in one short line. The rest of a step is one more call away. */
function compact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compact);
  if (!isFields(value)) return value;
  if (typeof value.seq === 'number') {
    const children = listAt(value, 'steps', 'children');
    return {
      ...Object.fromEntries(
        stepFields
          .filter((key) => value[key] != null && value[key] !== '' && value[key] !== 0)
          .map((key) => [key, value[key]]),
      ),
      seq: value.seq,
      ...(children === undefined ? {} : { steps: children.map(compact) }),
    };
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, held]) => [
      key,
      key === 'steps' || key === 'children' || key === 'run' || key === 'runs' ? compact(held) : held,
    ]),
  );
}

export const workTools: readonly Tool[] = [
  overview,
  queue,
  productRegister,
  guide,
  draftSave,
  releaseRequest,
  placementRecord,
  ask,
  trace,
];
