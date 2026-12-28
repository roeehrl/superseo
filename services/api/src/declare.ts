/**
 * How a group's handlers are declared. The default export of src/routes/<main|admin>/<group>.ts is
 *
 *   mainRoutes(contracts, {
 *     'plan.get': { run: async (ctx, input) => ... },                       READ and WRITE
 *     'plan.remove': { would: async (ctx, input) => ..., run: ... },        DANGER with the release `confirm`
 *     'thread.reply_send': person({ payload, request, run }),               the release `person`
 *     'plan.update': unbuilt,                                               nobody has built it
 *   })
 *
 * The shape of each handler follows from its line in the registry, and its input and answer from its
 * contract, so a wrong name, a missing line or a wrong field does not compile.
 */
import type {
  AdminGroupName,
  AnyContract,
  GroupContracts,
  InputOf,
  MainGroupName,
  OutputOf,
  Server,
  UnbuiltContract,
  Wire,
} from '@superseo/api-contract/ops';
import type {
  ActsOn,
  ApiCaller,
  ApprovedItem,
  ReleaseItem,
  ReleasePayload,
} from '@superseo/api-contract/ports';
import type { Clock, IdSource, wouldSchema } from '@superseo/api-contract/primitives';
import type { adminOperations, mainOperations } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from './context.ts';
import type { PageViewsPort } from './hub/port.ts';
import { assertGrant, type ReleaseGrant } from './pipeline/grant.ts';

export type Would = z.infer<typeof wouldSchema>;
type Awaitable<Value> = Value | Promise<Value>;

/** What the call acts on, for the autonomy table. Left out: product_id, venue_id and account_id of the input. */
interface SaysWhatItActsOn<Input> {
  acts_on?(ctx: ReadContext, input: Input): Awaitable<ActsOn>;
}

/** What a handler's pre-transaction step receives: no open database connection is held while it waits. */
export interface BeforeContext {
  readonly server: Server;
  readonly caller: ApiCaller;
  readonly orgId: string | null;
  readonly operation: string;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly now: Date;
  readonly page: PageViewsPort;
  /** Runs a short read-only transaction, closed before waiting on anything outside. */
  read<Result>(fn: (trx: Trx) => Promise<Result>): Promise<Result>;
}

export interface ReadHandler<Input = never, Data = unknown> {
  /**
   * It leaves a mark of the reading itself: a row in `access_log`, such as `file.get`, or in `audit_log` where the
   * design names it, as an intent at the page. Nothing else may be written by a READ.
   */
  readonly leaves_log?: true;
  /** Runs before the call's transaction opens, so waiting on an outside page holds no database connection. */
  before?(ctx: BeforeContext, input: Input): Awaitable<unknown>;
  run(ctx: ReadContext, input: Input, pre?: unknown): Awaitable<Data>;
}

export interface WriteHandler<Input = never, Data = unknown> extends SaysWhatItActsOn<Input> {
  /**
   * For a line that works in an organization which is not yet one of the caller's: `member.invite_accept`
   * finds it by the invitation's token. Null: there is none, and the call answers `not_found`.
   */
  organization?(trx: Trx, input: Input, now: Date): Promise<string | null>;
  /** Runs before the call's transaction opens (after switches and idempotency are checked). */
  before?(ctx: BeforeContext, input: Input): Awaitable<unknown>;
  run(ctx: WriteContext, input: Input, pre?: unknown): Awaitable<Data>;
}

export interface DangerHandler<Input = never, Data = unknown> extends WriteHandler<Input, Data> {
  /**
   * What would happen, in one sentence with its numbers, and what it would cost. It refuses what `run`
   * would refuse. It runs in a transaction that cannot change anything.
   */
  would(ctx: ReadContext, input: Input): Awaitable<Would>;
}

export interface PersonHandler<Input = never, Data = unknown, Payload extends ReleasePayload = ReleasePayload>
  extends SaysWhatItActsOn<Input> {
  readonly payload: z.ZodType<Payload>;
  /** Exactly what would go out. It makes no effect: the release step stores it. */
  request(ctx: WriteContext, input: Input): Awaitable<ReleaseItem<Payload>>;
  /**
   * Makes the effect, from the payload that was approved. It is not given the input of the call: what it
   * needs is in the payload. Only the pipeline can call it, because only the pipeline can make a grant.
   */
  run(ctx: WriteContext, item: ApprovedItem<Payload>, grant: ReleaseGrant): Awaitable<Data>;
}

/** `browser.act`: `person` in one state of the record and `confirm` in the other. */
export interface ByStateHandler<Input = never, Data = unknown> {
  by_state(ctx: ReadContext, input: Input): Awaitable<'person' | 'confirm'>;
  readonly person: PersonHandler<Input, Data>;
  readonly confirm: DangerHandler<Input, Data>;
}

/** The mark of an operation that nobody has built. src/routes/unbuilt.generated.json lists them. */
export const unbuilt = { unbuilt: true } as const;
export type Unbuilt = typeof unbuilt;

export type AnyHandler = ReadHandler | WriteHandler | DangerHandler | PersonHandler | ByStateHandler;

type Entry = (typeof mainOperations)[number] | (typeof adminOperations)[number];
type EntryOf<Of extends Server, Name> = Extract<
  Of extends 'main' ? (typeof mainOperations)[number] : (typeof adminOperations)[number],
  { name: Name }
>;

type HandlerFor<Line extends Entry, Input, Data> = Line['release'] extends 'person'
  ? PersonHandler<Input, Data>
  : Line['release'] extends 'by_state'
    ? ByStateHandler<Input, Data>
    : Line['release'] extends 'confirm'
      ? DangerHandler<Input, Data>
      : Line['effect'] extends 'READ'
        ? ReadHandler<Input, Data>
        : WriteHandler<Input, Data>;

export type HandlersOf<Of extends Server, Operations> = {
  readonly [Name in keyof Operations]: Operations[Name] extends UnbuiltContract
    ? Unbuilt
    : HandlerFor<EntryOf<Of, Name>, InputOf<Operations[Name]>, Wire<OutputOf<Operations[Name]>>> | Unbuilt;
};

export interface RouteGroup {
  readonly server: Server;
  readonly group: string;
  readonly contracts: Readonly<Record<string, AnyContract>>;
  readonly handlers: Readonly<Record<string, AnyHandler | Unbuilt>>;
}

type Operations = Readonly<Record<string, AnyContract>>;

function routes(contracts: GroupContracts, handlers: object): RouteGroup {
  return {
    server: contracts.server,
    group: contracts.group,
    contracts: contracts.operations,
    handlers: handlers as RouteGroup['handlers'],
  };
}

/** The default export of src/routes/main/<group>.ts. */
export function mainRoutes<Group extends MainGroupName, Of extends Operations>(
  contracts: GroupContracts<'main', Group, Of>,
  handlers: HandlersOf<'main', Of>,
): RouteGroup {
  return routes(contracts, handlers);
}

/** The default export of src/routes/admin/<group>.ts. */
export function adminRoutes<Group extends AdminGroupName, Of extends Operations>(
  contracts: GroupContracts<'admin', Group, Of>,
  handlers: HandlersOf<'admin', Of>,
): RouteGroup {
  return routes(contracts, handlers);
}

/**
 * Some handlers of a big group, in a file of its own: src/routes/main/<group>/<words>.ts exports
 * `mainPart(contracts, { ... })`, and <group>.ts spreads the parts into its `mainRoutes`.
 */
export function mainPart<Of extends Operations, const Names extends keyof Of>(
  _contracts: GroupContracts<'main', string, Of>,
  handlers: Pick<HandlersOf<'main', Of>, Names>,
): Pick<HandlersOf<'main', Of>, Names> {
  return handlers;
}

export function adminPart<Of extends Operations, const Names extends keyof Of>(
  _contracts: GroupContracts<'admin', string, Of>,
  handlers: Pick<HandlersOf<'admin', Of>, Names>,
): Pick<HandlersOf<'admin', Of>, Names> {
  return handlers;
}

/** Declares a handler with a pre-transaction `before` step, keeping `pre` strongly typed into `run`. */
export function beforeTx<Input, Data, Pre>(handler: {
  readonly leaves_log: true;
  before(ctx: BeforeContext, input: Input): Awaitable<Pre>;
  run(ctx: ReadContext, input: Input, pre: Pre): Awaitable<Data>;
}): ReadHandler<Input, Data>;
export function beforeTx<Input, Data, Pre>(handler: {
  readonly acts_on?: SaysWhatItActsOn<Input>['acts_on'];
  before(ctx: BeforeContext, input: Input): Awaitable<Pre>;
  run(ctx: WriteContext, input: Input, pre: Pre): Awaitable<Data>;
}): WriteHandler<Input, Data>;
export function beforeTx<Input, Data, Pre>(handler: {
  readonly leaves_log?: true;
  readonly acts_on?: SaysWhatItActsOn<Input>['acts_on'];
  before(ctx: BeforeContext, input: Input): Awaitable<Pre>;
  run(ctx: WriteContext, input: Input, pre: Pre): Awaitable<Data>;
}): ReadHandler<Input, Data> | WriteHandler<Input, Data> {
  return {
    ...(handler.leaves_log === true ? { leaves_log: true as const } : {}),
    ...(handler.acts_on === undefined ? {} : { acts_on: handler.acts_on }),
    before: (ctx: BeforeContext, input: Input) => handler.before(ctx, input),
    run: (ctx: ReadContext | WriteContext, input: Input, pre?: unknown) =>
      handler.run(ctx as WriteContext, input, pre as Pre),
  };
}

/** Declares the handler of a `person` line. Its `run` refuses to start without the pipeline's grant. */
export function person<Input, Data, Payload extends ReleasePayload>(
  handler: PersonHandler<Input, Data, Payload>,
): PersonHandler<Input, Data> {
  return {
    payload: handler.payload,
    ...(handler.acts_on === undefined ? {} : { acts_on: handler.acts_on }),
    request: handler.request,
    run(ctx, item, grant) {
      assertGrant(grant, item);
      return handler.run(ctx, { ...item, payload: handler.payload.parse(item.payload) }, grant);
    },
  };
}
