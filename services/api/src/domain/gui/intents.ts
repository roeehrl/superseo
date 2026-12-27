/**
 * What an agent asks of the tab that it is linked to. Chapter 18b section 4.6. A page that does not do it is no
 * fault of the work: the answer says why, and only an intent that makes no sense is refused.
 */

import { createHash } from 'node:crypto';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type {
  intentFields,
  intentWordSchema,
  markAnswerSchema,
  viewStateSchema,
} from '@superseo/api-contract/ops/main/gui';
import { intentWordSchema as words } from '@superseo/api-contract/ops/main/gui';
import { adminOperation, mainOperation } from '@superseo/api-contract/registry';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import type { View, Views } from '../../hub/index.ts';
import { writeAudit } from '../../pipeline/logs.ts';
import { callerKey } from '../../pipeline/who.ts';
import { recordView } from './links.ts';
import { whyNotShown, wrongReport } from './screens.ts';
import { isLinkOf, openView, personOf, type ShownView, shownView, tabsOf } from './views.ts';

type IntentInput = z.output<z.ZodObject<typeof intentFields>>;
type Word = z.infer<typeof intentWordSchema>;
type MarkAnswer = z.infer<typeof markAnswerSchema>;

/** What a page sends with its word, by the schema of its app: `pageResultOf`. */
export type PageResult<Content> = z.ZodType<{
  state?: z.infer<typeof viewStateSchema> | undefined;
  why?: string | undefined;
  marks?: MarkAnswer[] | undefined;
  content?: Content | undefined;
}>;

interface Asked<Content> {
  readonly answer: Word;
  readonly why: string | null;
  /** The tab as it is after it. Null: there is none. */
  readonly view: View | null;
  readonly marks: MarkAnswer[] | null;
  readonly content: Content | null;
}

const hashed = (text: string): string => createHash('sha256').update(text).digest('hex');
/** The last part of the ids of an agent's intents. */
const tagOf = (agent: string): string => hashed(agent).slice(0, 12);

/**
 * An id that says whose intent it is, so that the page's yes is given to the agent that the bar names and to no
 * other. The rest of it is as random as the id that it is made from.
 */
function intentIdOf(seed: string, agent: string): string {
  const hex = hashed(seed);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${tagOf(agent)}`;
}

/** The agent that sent this intent is still the one linked to the tab, and the showing is not stopped. */
export const isAskedByLinked = (intentId: string, view: View | null): boolean =>
  view !== null && !view.stopped && view.link !== null && intentId.endsWith(tagOf(view.link.agent));

/**
 * The tabs that are being waited for, of each server's own hub. A call that waits for a page keeps its connection
 * to the database, and the page needs one to answer. So only a few wait at once, whatever the number of tabs that
 * sleep: "the work never waits for the page" (18b section 4.6).
 */
const waited = new WeakMap<Views, Set<string>>();
export const mostWaiting = 3;

/** Asks the page, and reads its answer by the schema of its app: a field that is not in it goes no further. */
async function ask<Content>(
  ctx: ReadContext,
  id: string,
  intent: { view: View; kind: IntentInput['kind']; body: Readonly<Record<string, unknown>> },
  schema: PageResult<Content>,
): Promise<Asked<Content>> {
  const { views } = ctx.page;
  const { kind, body, view: before } = intent;
  const waiting = waited.get(views) ?? new Set();
  waited.set(views, waiting);
  if (waiting.has(before.id)) {
    return unasked('timeout', 'The page has not answered the intent before this one.', before);
  }
  if (waiting.size >= mostWaiting) {
    return unasked('timeout', 'Too many pages are being asked at this moment.', before);
  }
  waiting.add(before.id);
  let given: Awaited<ReturnType<typeof ctx.page.intend>>;
  try {
    given = await ctx.page.intend(ctx.port, { id, kind, body });
  } finally {
    waiting.delete(before.id);
  }
  const now = given.view_id === null ? null : await views.get(personOf(ctx), given.view_id);
  const { answer, ...more } = given.result ?? {};
  const word = words.parse(answer);
  // The person can end the showing while the answer is on its way.
  if (word === 'ok' && !isAskedByLinked(id, now)) return unasked('stopped', stoppedNow, now ?? undefined);
  const read = schema.safeParse(more);
  const state = read.success ? read.data.state : undefined;
  if (!read.success || (state !== undefined && wrongReport(ctx.server, state) !== undefined)) {
    return unasked('unsupported', strange, now ?? undefined);
  }
  const { why = null, marks = null, content = null } = read.data;
  // The page says with its answer how it stands after it. Its own report comes a moment later.
  return { answer: word, why, view: now === null ? null : { ...now, ...state }, marks, content };
}

const stoppedNow = 'The showing was stopped, or your link ended, before the page answered.';
const strange = 'The page answered in words that this version does not know. A reload helps.';

/** The body of each kind, and a refusal of what does not belong to it. */
function bodyOf({ kind, screen, params, marks }: IntentInput): Readonly<Record<string, unknown>> {
  const only = (field: string, given: unknown, of: string) => {
    if (given !== undefined && kind !== of) throw refuse.invalid(field, `${field} belongs to "${of}" alone.`);
  };
  only('screen', screen, 'show');
  only('params', params, 'show');
  only('marks', marks, 'mark');
  if (kind === 'show') {
    if (screen === undefined)
      throw refuse.invalid('screen', 'Name the screen to show. gui.manifest lists them.');
    return { screen, params: params ?? {} };
  }
  if (kind === 'mark') {
    if (marks === undefined) throw refuse.invalid('marks', 'Give the marks to draw.');
    return { marks };
  }
  return {};
}

const roleOf = ({ caller }: ReadContext): string | null => ('role' in caller ? caller.role : null);

const noLink = 'No open page is linked to you. gui.link_set links the one that the person looked at last.';
const otherTab = 'That tab is closed, or is not the one that is linked to you.';

export interface SentIntent<Content> {
  readonly answer: Word;
  readonly why: string | null;
  readonly view: ShownView | null;
  readonly marks: MarkAnswer[] | null;
  readonly content: Content | null;
}

/** `gui.intent_send`. Each intent leaves its audit row, whatever the page says to it. */
export async function sendIntent<Content>(
  ctx: WriteContext,
  input: IntentInput,
  schema: PageResult<Content>,
): Promise<SentIntent<Content>> {
  const body = bodyOf(input);
  const id = intentIdOf(ctx.ids.next(), callerKey(ctx.caller));
  const linked = (await tabsOf(ctx)).find((view) => isLinkOf(ctx.caller, view));
  const closed =
    input.kind === 'show' && input.screen !== undefined
      ? whyNotShown(ctx.server, roleOf(ctx), input.screen, input.params ?? {})
      : null;

  let asked: Asked<Content>;
  if (closed !== null) asked = unasked(closed.answer, closed.why, linked);
  else if (linked === undefined) asked = unasked('no_view', noLink, undefined);
  else if (input.view_id !== undefined && input.view_id !== linked.id) {
    asked = unasked('no_view', otherTab, undefined);
  } else asked = await ask(ctx, id, { view: linked, kind: input.kind, body }, schema);

  const { view } = asked;
  if (view !== null) recordView(ctx, view);
  // A look and an answer that is no yes leave the page as it was.
  if (view === null || asked.answer !== 'ok' || input.kind === 'look') ctx.unchanged();
  ctx.audit({
    details: {
      intent_id: id,
      kind: input.kind,
      answer: asked.answer,
      ...(input.screen === undefined ? {} : { screen: input.screen }),
      ...(input.marks === undefined ? {} : { marks: input.marks.length }),
    },
  });
  return {
    answer: asked.answer,
    why: asked.why,
    view: view === null ? null : shownView(ctx.caller, view),
    marks: input.kind === 'mark' ? asked.marks : null,
    content: input.kind === 'look' && asked.answer === 'ok' ? asked.content : null,
  };
}

const unasked = <Content>(answer: Word, why: string, view: View | undefined): Asked<Content> => ({
  answer,
  why,
  view: view ?? null,
  marks: null,
  content: null,
});

const notNamed = 'The bar in the tab names whoever reads what it shows. gui.link_set links you.';
const behind = 'Only the tab that the person looked at last is read. Leave out view_id for that one.';
const elsewhere = 'You are linked to another tab. gui.link_set moves the link to the tab in front.';
const heldBy = (name: string) =>
  `${name} is linked to the tab, and a tab shows itself to one agent at a time.`;

/** Why nothing was read, for the words that a page or the server says without a reason of their own. */
const unread: Readonly<Record<Exclude<Word, 'ok'>, string>> = {
  held: 'The page holds still.',
  stopped: 'The person stopped the showing in this tab.',
  not_found: 'The page found nothing to read.',
  forbidden: 'The page does not let this be read.',
  unsupported: 'The page is an older build that cannot be read.',
  no_view: 'The tab was closed just now.',
  timeout: 'The page did not answer in time.',
};

export interface SeenView<Content> {
  readonly view: ShownView;
  readonly content: Content | null;
  readonly content_missing: string | null;
}

/** Why the caller may not read this tab now, or undefined. */
function whyNotRead(caller: ReadContext['caller'], view: View, open: readonly View[]): string | undefined {
  if (isLinkOf(caller, view)) return undefined;
  // A person sees their own page. Only an agent has to ask it.
  if (caller.kind !== 'person_agent') return notNamed;
  if (view.stopped) return unread.stopped;
  if (view.link !== null) return heldBy(view.link.name);
  if (view.id !== open[0]?.id) return behind;
  return open.some((other) => isLinkOf(caller, other)) ? elsewhere : undefined;
}

/**
 * `gui.view_state_get`: what the tab last said of itself, and what is on it. The platform keeps nothing that a
 * page shows (02 section 4), so that part is asked of the page now. Without it the rest is still the answer.
 *
 * The line is open to a Read only login, which cannot call `gui.link_set`. An agent with no link is therefore
 * linked while it reads and no longer: the bar names it for that time, and Stop and Disconnect hold.
 */
export async function seeView<Content>(
  ctx: ReadContext,
  viewId: string | undefined,
  schema: PageResult<Content>,
): Promise<SeenView<Content>> {
  const { caller } = ctx;
  const { views } = ctx.page;
  const view = await openView(ctx, viewId);
  const shown = (missing: string): SeenView<Content> => ({
    view: shownView(caller, view),
    content: null,
    content_missing: missing,
  });
  const closed = whyNotRead(caller, view, await tabsOf(ctx));
  if (closed !== undefined) return shown(closed);

  const id = intentIdOf(ctx.ids.next(), callerKey(caller));
  const forNow = !isLinkOf(caller, view);
  let asked: Asked<Content>;
  try {
    if (forNow) {
      const linked = await views.link(personOf(ctx), caller);
      // The person went to another tab in the moment between, and that one was not asked for.
      if (linked?.id !== view.id || !isLinkOf(caller, linked)) return shown(behind);
    }
    asked = await ask(ctx, id, { view, kind: 'look', body: {} }, schema);
  } catch (error) {
    // Over the limit of intents nothing was asked.
    if (error instanceof RefusedError) return shown(error.message);
    throw error;
  } finally {
    if (forNow) await views.unlink(personOf(ctx), { caller });
  }
  await writeAudit(ctx.trx, {
    entry: operationOf(ctx),
    caller,
    orgId: ctx.port.orgId,
    outcome: 'ok',
    record: { kind: 'view', id: view.id, name: (asked.view ?? view).screen },
    details: { intent_id: id, kind: 'look', answer: asked.answer },
  });
  if (asked.answer !== 'ok') return shown(asked.why ?? unread[asked.answer]);
  if (asked.content === null || asked.view === null) return shown(unread.not_found);
  const link = forNow ? null : asked.view.link;
  return { view: shownView(caller, { ...asked.view, link }), content: asked.content, content_missing: null };
}

const operationOf = ({ server }: ReadContext) =>
  server === 'main' ? mainOperation('gui.view_state_get') : adminOperation('gui.view_state_get');
