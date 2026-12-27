/**
 * A browser session that a job works by itself, with no agent in it. Chapter 04 section 7, chapter 21 section 14.
 *
 *   const read = await withSession(ctx, { org_id, product_id, venue_id, account_id: null, goal, key }, async (session) => {
 *     const page = await session.read({ kind: 'open', address });
 *     return page.tree;
 *   });
 *   if (isLater(read)) return read;
 *   if ('ended' in read) ...           // why there is no reading
 *   read.done                          // what the work answered
 *
 * No job stands still while a session waits for its place, for its browser or for a person: it comes back, and finds
 * its own session by `key`. The work begins again from its start then, so it changes nothing by itself.
 */

import { doorOf } from '@superseo/api/domain/browser/door';
import { hostsOf, placeOfPage, readPlaces } from '@superseo/api/domain/browser/places';
import { askBroker } from '@superseo/api/domain/browser/protocol';
import { findSession } from '@superseo/api/domain/browser/records';
import { type MainInput, RefusedError, refuse } from '@superseo/api-contract/ops';
import { orgFileKey } from '@superseo/api-contract/ports';
import type { Answer } from '@superseo/api-contract/primitives';
import { isListed } from '@superseo/guardrails/browser';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { contextFor } from '../operation-context.ts';

export interface SessionToWork {
  readonly org_id: string;
  readonly product_id: string | null;
  /** The account that signs in. Null: the open web, with no sign-in. */
  readonly account_id: string | null;
  /** The place whose hosts the session may open. Left out: the task or the approved item names it. */
  readonly venue_id?: string | null;
  readonly task_id?: string | null;
  readonly approval_id?: string | null;
  /** What it is to reach, stated as something that can be checked. */
  readonly goal: string;
  /** The same for each try of the same work, and another one for the next: a kind, the record and the day. */
  readonly key: string;
}

export interface SeenPage {
  readonly url: string;
  /** The title and the page as an accessibility tree. It is text from outside. */
  readonly text: string;
  readonly is_cut: boolean;
  readonly wall: 'consent' | 'sign_in' | 'captcha' | 'code' | 'device_approval' | 'passkey' | null;
  readonly step: number;
}

export interface WorkingSession {
  readonly id: string;
  /** The page as it is after one step. The place's own rule says how often and which fields. */
  read(step?: MainInput<'browser.read'>['step']): Promise<SeenPage>;
  /** Stores a picture of the page under `name` and answers its key in the file store. */
  capture(name: string): Promise<string>;
  /**
   * Types words into the page that is open and presses its control, once for each `once`. It is for words that were
   * released before the job started, such as a prompt of a released set: a text that waits for a yes is `leave` of
   * src/sending. False: the page asks for a person first, who is told.
   */
  submit(asked: {
    readonly once: string;
    readonly address: string;
    readonly fields: readonly { readonly name: string; readonly value: string }[];
    readonly control: string;
  }): Promise<boolean>;
  /** Gives the page to a person. The job waits for them and begins the work again. */
  askPerson(
    asked: Pick<MainInput<'browser.handoff_open'>, 'reason' | 'detail'> & { address?: string },
  ): Promise<never>;
}

export interface SessionEnd {
  readonly reason: /** Nobody took the hand-off, three times. */
    | 'nobody_came'
    /** The account has no sign-in in a place where it may run. A person signs in first. */
    | 'signed_out'
    /** It waited for its place for half a day. */
    | 'no_place'
    /** A person, a limit or a cancelled task stopped it. */
    | 'stopped'
    /** The browser broke, three times. */
    | 'failed'
    /** The place's rule or the allow-list closes it. */
    | 'not_allowed';
  readonly detail: string;
  readonly session_id: string | null;
}

export type Worked<Result> = { readonly done: Result } | { readonly ended: SessionEnd } | Later;

const second = 1_000;
const minute = 60 * second;
/** A stored answer to `browser.session_open` lasts a day, so the wait for a place ends well before it. */
const patienceMs = 12 * 60 * minute;
const triesMost = 3;
/** A hand-off lapses after an hour. A person who could not come then may come some hours later. */
const afterLapseMs = 4 * 60 * minute;

export const isLater = (value: unknown): value is Later =>
  typeof value === 'object' && value !== null && 'later' in value && 'because' in value;

/** Thrown out of the work when the session cannot go on now. `withSession` answers it. */
class NotNow extends Error {
  readonly until: Date;
  readonly closes: boolean;
  constructor(until: Date, because: string, closes: boolean) {
    super(because);
    this.until = until;
    this.closes = closes;
  }
}

const scrollsMost = 8;
/** A page that is too long for one look, read from its top to its end: what is seen twice stands there once. */
export async function readWhole(session: Pick<WorkingSession, 'read'>, first: SeenPage): Promise<SeenPage> {
  let page = first;
  const lines = first.text.split('\n');
  for (let scrolls = 0; page.is_cut && scrolls < scrollsMost; scrolls += 1) {
    page = await session.read({ kind: 'scroll', to: 'down' });
    if (page.wall !== null) break;
    const next = page.text.split('\n');
    const from = next.lastIndexOf(lines.at(-1) ?? '') + 1;
    // The title, the empty line and the line of the document stand over every part.
    const more = next.slice(from === 0 ? 3 : from);
    if (more.length === 0) break;
    lines.push(...more);
  }
  return { ...page, text: lines.join('\n') };
}

/** The data, or the refusal as it would be thrown inside an operation. */
export function dataOf<Data>(answer: Answer<Data>): Data {
  if (answer.status === 'ok') return answer.data as Data;
  if (answer.status === 'refused') throw new RefusedError(answer.refusal);
  throw new Error(`A job got the answer ${answer.status}`);
}

interface Row {
  readonly id: string;
  readonly state: string;
  readonly end_reason: string | null;
  readonly end_detail: string | null;
  readonly queued_at: Date;
  readonly ended_at: Date | null;
}
const readRow = (ctx: JobContext, orgId: string, id: string): Promise<Row> =>
  ctx.inOrg(orgId, ({ trx }) =>
    trx
      .selectFrom('browser_sessions')
      .select(['id', 'state', 'end_reason', 'end_detail', 'queued_at', 'ended_at'])
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),
  );

/** The states between two steps of the broker, and how soon to look again. */
const comesBackAfter: Readonly<Record<string, number>> = {
  queued: minute,
  starting: 10 * second,
  closing: 10 * second,
  handoff: 2 * minute,
};
/** Reasons of the browser and not of anybody's will. A session is never moved: another one is opened. */
const broke: ReadonlySet<string | null> = new Set([
  'pass_refused',
  'profile_not_opened',
  'browser_not_started',
  'crashed',
  'place_lost',
  'no_progress',
]);

type Found = { readonly running: Row } | { readonly ended: SessionEnd } | Later;

/** Walks over the sessions of this work in their order: the last one runs, waits, or says why there is none. */
async function sessionFor(ctx: JobContext, asked: SessionToWork): Promise<Found> {
  const { org_id, key, goal, product_id, account_id } = asked;
  const soon = (ms: number, because: string) => later(new Date(ctx.clock.now().getTime() + ms), because);
  let lapses = 0;
  let faults = 0;
  for (let n = 0; ; n += 1) {
    const opened = await ctx.routes.asSystem(
      { org_id, kind: ctx.kind, key: `${key}:session:${n}` },
      'browser.session_open',
      {
        goal,
        product_id,
        account_id,
        ...(asked.venue_id == null ? {} : { venue_id: asked.venue_id }),
        ...(asked.task_id == null ? {} : { task_id: asked.task_id }),
        ...(asked.approval_id == null ? {} : { approval_id: asked.approval_id }),
      },
    );
    if (opened.status !== 'ok') {
      if (opened.status !== 'refused') throw new Error(`Opening a session answered ${opened.status}`);
      const { reason, next } = opened.refusal;
      const detail = next?.text ?? 'The session was refused.';
      if (reason === 'switch') return soon(10 * minute, detail);
      const isSignedOut = reason === 'state' && account_id !== null;
      return { ended: { reason: isSignedOut ? 'signed_out' : 'not_allowed', detail, session_id: null } };
    }
    const session = await readRow(ctx, org_id, opened.data.id);
    const { id, state, end_reason, ended_at } = session;
    if (state === 'running') return { running: session };
    const wait = comesBackAfter[state];
    if (wait !== undefined) {
      if (state === 'queued' && ctx.clock.now().getTime() - session.queued_at.getTime() >= patienceMs) {
        await close(ctx, asked, id, 'It waited for its place for half a day');
        return {
          ended: { reason: 'no_place', detail: 'No browser was free for half a day.', session_id: id },
        };
      }
      return soon(wait, `The browser session is ${state}`);
    }
    const detail = session.end_detail ?? end_reason ?? state;
    const end = (reason: SessionEnd['reason']) => ({ ended: { reason, detail, session_id: id } });
    if (state === 'finished') continue; // An earlier run worked it, and was cut before it wrote down what it read.
    if (end_reason === 'handoff_lapsed' || end_reason === 'person_idle') {
      lapses += 1;
      if (lapses === triesMost) return end('nobody_came');
      const again = new Date((ended_at ?? ctx.clock.now()).getTime() + afterLapseMs);
      if (again > ctx.clock.now()) return later(again, 'Nobody took the hand-off');
    } else if (end_reason === 'signed_out') return end('signed_out');
    else if (broke.has(end_reason)) {
      faults += 1;
      if (faults === triesMost) return end('failed');
    } else if (end_reason !== 'switch') return end('stopped');
  }
}

async function close(
  ctx: JobContext,
  { org_id }: Pick<SessionToWork, 'org_id'>,
  session_id: string,
  note: string | null,
): Promise<void> {
  const answer = await ctx.routes.asSystem({ org_id, kind: ctx.kind }, 'browser.session_close', {
    session_id,
    goal_met: note === null,
    ...(note === null ? {} : { note: note.slice(0, 1000) }),
  });
  // One that a person holds stays theirs, and lapses by itself after an hour.
  if (answer.status === 'refused') {
    const row = await readRow(ctx, org_id, session_id);
    if (row.state === 'queued') {
      throw new Error(
        `Could not close queued session ${session_id}: ${answer.refusal.next?.text ?? answer.refusal.reason}`,
      );
    }
    ctx.log.info({ session_id }, 'The session is not closed by its job');
  }
}

function workingSession(
  ctx: JobContext,
  { org_id, venue_id = null }: SessionToWork,
  id: string,
): WorkingSession {
  const system = { org_id, kind: ctx.kind };
  const refused = (error: RefusedError): Error => {
    const { reason } = error.refusal;
    const now = ctx.clock.now().getTime();
    if (reason === 'limit')
      return new NotNow(retryAt(error) ?? new Date(now + 10 * minute), error.message, true);
    // It went to a person, or its machine went away, while the step was under way. The row says which.
    if (reason === 'state') return new NotNow(new Date(now + 10 * second), error.message, false);
    if (reason === 'switch') return new NotNow(new Date(now + 10 * minute), error.message, true);
    return error;
  };
  const asking = async <Result>(work: () => Promise<Result>): Promise<Result> => {
    try {
      return await work();
    } catch (error) {
      throw error instanceof RefusedError ? refused(error) : error;
    }
  };
  return {
    id,
    read: (step = { kind: 'look' }) =>
      asking(async () => {
        const answer = await ctx.routes.asSystem(system, 'browser.read', { session_id: id, step });
        const { url, is_cut, wall, step: n } = dataOf(answer);
        return { url, is_cut, wall, step: n, text: answer.outside?.[0]?.text ?? '' };
      }),
    capture: (name) =>
      asking(async () => {
        const picture = dataOf(await ctx.routes.asSystem(system, 'browser.frame_get', { session_id: id }));
        const key = orgFileKey(org_id, `captures/${id}`, `${name}.${picture.content_type.split('/')[1]}`);
        await ctx.ports.files.put({
          key,
          body: Buffer.from(picture.base64, 'base64'),
          content_type: picture.content_type,
        });
        return key;
      }),
    submit: ({ once, address, fields, control }) =>
      asking(() =>
        ctx.inOrg(org_id, async (call) => {
          const own = contextFor(call, ctx);
          const session = await findSession(own, id);
          // A session keeps the hosts of the place it was opened for, and not which one it was.
          const named = await readPlaces(own, [venue_id]);
          const host = URL.parse(address)?.hostname ?? '';
          const place =
            (await placeOfPage(own, session, address)) ?? named.find((one) => isListed(host, hostsOf(one)));
          if (place === undefined)
            throw refuse.guardrail('allow_list', 'The page is not at the place of the session.');
          const done = await askBroker(own, id, 'act', {
            once,
            address,
            fields: fields.map((field) => ({ ...field })),
            control,
            rules: {
              hosts: hostsOf(place),
              platform_hosts: [...doorOf(own).platform_hosts],
              may_write: place.rule.may_write,
            },
          });
          return done.outcome === 'done';
        }),
      ),
    askPerson: (asked) =>
      asking(async () => {
        dataOf(await ctx.routes.asSystem(system, 'browser.handoff_open', { session_id: id, ...asked }));
        throw new NotNow(
          new Date(ctx.clock.now().getTime() + (comesBackAfter.handoff ?? 0)),
          'A person is asked to go on in the browser',
          false,
        );
      }),
  };
}

const retryAt = ({ refusal }: RefusedError): Date | null =>
  refusal.next?.retry_at === undefined ? null : new Date(refusal.next.retry_at);

/** Opens a session or finds the one of an earlier try, works in it once it runs, and closes it whatever happens. */
export async function withSession<Result>(
  ctx: JobContext,
  asked: SessionToWork,
  work: (session: WorkingSession) => Promise<Result>,
): Promise<Worked<Result>> {
  const found = await sessionFor(ctx, asked);
  if (!('running' in found)) return found;
  const { id } = found.running;
  try {
    const done = await work(workingSession(ctx, asked, id));
    await close(ctx, asked, id, null);
    return { done };
  } catch (error) {
    if (error instanceof NotNow) {
      if (error.closes) await close(ctx, asked, id, error.message);
      return later(error.until, error.message);
    }
    await close(ctx, asked, id, error instanceof Error ? error.message : String(error));
    if (error instanceof RefusedError) {
      return { ended: { reason: 'not_allowed', detail: error.message, session_id: id } };
    }
    throw error;
  }
}
