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
import type { BeforeContext } from '../../declare.ts';
import type { View, Views } from '../../hub/index.ts';
import { writeAudit } from '../../pipeline/logs.ts';
import { callerKey } from '../../pipeline/who.ts';
import { recordView } from './links.ts';
import { whyNotShown, wrongReport } from './screens.ts';
import { isLinkOf, openTabs, personOf, pickOpenView, type ShownView, shownView } from './views.ts';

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

export interface PreparedIntent<Content> {
  readonly id: string;
  readonly asked: Asked<Content>;
}

export type PreparedSee<Content> =
  | { readonly kind: 'missing'; readonly view: View; readonly missing: string }
  | {
      readonly kind: 'asked';
      readonly id: string;
      readonly view: View;
      readonly asked: Asked<Content>;
      readonly forNow: boolean;
    };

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
 * Tabs with an intent currently in flight, per server hub. Because intents wait outside any database
 * transaction, there is no global cap across tabs; only one intent waits on a given tab at a time.
 */
const waited = new WeakMap<Views, Set<string>>();

/** Asks the page, and reads its answer by the schema of its app: a field that is not in it goes no further. */
async function ask<Content>(
  ctx: BeforeContext,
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
  waiting.add(before.id);
  let given: Awaited<ReturnType<typeof ctx.page.ask>>;
  try {
    given = await ctx.page.ask(ctx.caller, { id, kind, body });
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

const roleOf = ({ caller }: Pick<BeforeContext, 'caller'>): string | null =>
  'role' in caller ? caller.role : null;

const noLink = 'No open page is linked to you. gui.link_set links the one that the person looked at last.';
const otherTab = 'That tab is closed, or is not the one that is linked to you.';

export interface SentIntent<Content> {
  readonly answer: Word;
  readonly why: string | null;
  readonly view: ShownView | null;
  readonly marks: MarkAnswer[] | null;
  readonly content: Content | null;
}

/** Pre-transaction half of `gui.intent_send`: validates and asks the page with no DB connection held. */
export async function prepareIntent<Content>(
  ctx: BeforeContext,
  input: IntentInput,
  schema: PageResult<Content>,
): Promise<PreparedIntent<Content>> {
  const body = bodyOf(input);
  const id = intentIdOf(ctx.ids.next(), callerKey(ctx.caller));
  const open = await ctx.read((trx) => openTabs(trx, ctx.page.views, personOf(ctx), ctx.now));
  const linked = open.find((view) => isLinkOf(ctx.caller, view));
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
  return { id, asked };
}

/** Transaction half of `gui.intent_send`: records the event, audit row and answer. */
export function finishIntent<Content>(
  ctx: WriteContext,
  input: IntentInput,
  { id, asked }: PreparedIntent<Content>,
): SentIntent<Content> {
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
 * Pre-transaction half of `gui.view_state_get`: reads open tabs in a short transaction, then asks the page
 * with no database connection held.
 *
 * The line is open to a Read only login, which cannot call `gui.link_set`. An agent with no link is therefore
 * linked while it reads and no longer: the bar names it for that time, and Stop and Disconnect hold.
 */
export async function prepareSeeView<Content>(
  ctx: BeforeContext,
  viewId: string | undefined,
  schema: PageResult<Content>,
): Promise<PreparedSee<Content>> {
  const { caller } = ctx;
  const { views } = ctx.page;
  const open = await ctx.read((trx) => openTabs(trx, views, personOf(ctx), ctx.now));
  const view = pickOpenView(open, viewId);
  const closed = whyNotRead(caller, view, open);
  if (closed !== undefined) return { kind: 'missing', view, missing: closed };

  const id = intentIdOf(ctx.ids.next(), callerKey(caller));
  const forNow = !isLinkOf(caller, view);
  let asked: Asked<Content>;
  try {
    if (forNow) {
      const linked = await views.link(personOf(ctx), caller);
      // The person went to another tab in the moment between, or another agent took it first.
      if (linked === null || linked.id !== view.id) return { kind: 'missing', view, missing: behind };
      if (!isLinkOf(caller, linked)) {
        return { kind: 'missing', view, missing: linked.link !== null ? heldBy(linked.link.name) : behind };
      }
    }
    asked = await ask(ctx, id, { view, kind: 'look', body: {} }, schema);
  } catch (error) {
    // Over the limit of intents nothing was asked.
    if (error instanceof RefusedError) return { kind: 'missing', view, missing: error.message };
    throw error;
  } finally {
    if (forNow) await views.unlink(personOf(ctx), { caller });
  }
  return { kind: 'asked', id, view, asked, forNow };
}

/** Transaction half of `gui.view_state_get`: writes the audit row when a look was sent and shapes the answer. */
export async function finishSeeView<Content>(
  ctx: ReadContext,
  prepared: PreparedSee<Content>,
): Promise<SeenView<Content>> {
  const { caller } = ctx;
  if (prepared.kind === 'missing') {
    return { view: shownView(caller, prepared.view), content: null, content_missing: prepared.missing };
  }
  const { id, view, asked, forNow } = prepared;
  const shown = (missing: string): SeenView<Content> => ({
    view: shownView(caller, view),
    content: null,
    content_missing: missing,
  });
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
