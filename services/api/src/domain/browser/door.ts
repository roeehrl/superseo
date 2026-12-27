/**
 * What the port `browser` has beside its one command: the fetcher, the platform's own hosts, which nothing
 * ever opens, the public keys of the cloud broker, and the way to a runner's machine. The port makes them,
 * because it alone sees the configuration and the outside.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { AnswerOf, BrokerAsks } from '@superseo/browser-protocol';
import type { Trx } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { UnbuiltPartError } from '../../wiring/unbuilt.ts';
import type { PageFetcher } from './fetcher.ts';
import type { RunnerMessage } from './protocol.ts';

export interface BrowserDoor {
  readonly fetch: PageFetcher;
  /** The hosts of the two apps, of the two APIs and of the runners' address. */
  readonly platform_hosts: readonly string[];
}

export function doorOf(ctx: ReadContext): BrowserDoor {
  const port = ctx.browser as ReadContext['browser'] & Partial<BrowserDoor>;
  const { fetch, platform_hosts } = port;
  if (fetch === undefined || platform_hosts === undefined) {
    throw new UnbuiltPartError('The fetcher of the port browser (domain/browser)');
  }
  return { fetch, platform_hosts };
}

export type SignInLook = AnswerOf<BrokerAsks, 'sign_in_look'>;
/** What the end of a sign-in needs of the port. */
export interface SignInDoor {
  /** What the page of a session shows of its sign-in now. The person has the keyboard still, so it only looks. */
  lookAtSignIn(call: PortCall<Trx>, sessionId: string): Promise<SignInLook>;
}

/** Null: this port reaches no page, such as one of a test that has no broker. */
export async function lookAtSignIn(ctx: WriteContext, sessionId: string): Promise<SignInLook | null> {
  const port = ctx.browser as ReadContext['browser'] & Partial<SignInDoor>;
  return (await port.lookAtSignIn?.(ctx.port, sessionId)) ?? null;
}

/** What the vault and the removals need of the port. */
export interface MachineDoor {
  /** The public X25519 keys that the cloud broker opens boxes with today. The newest is first. */
  readonly sealing_keys: readonly Uint8Array[];
  /**
   * Tells a runner something and waits until it has done it, or the cloud broker where `runnerId` is null. False:
   * it is not connected.
   */
  tellRunner(call: PortCall<Trx>, runnerId: string | null, message: RunnerMessage): Promise<boolean>;
}

function machineDoorOf(ctx: ReadContext): MachineDoor {
  const port = ctx.browser as ReadContext['browser'] & Partial<MachineDoor>;
  const { sealing_keys, tellRunner } = port;
  if (sealing_keys === undefined || tellRunner === undefined) {
    throw new UnbuiltPartError('The keys and the runner channel of the port browser (domain/browser)');
  }
  return { sealing_keys, tellRunner: (...given) => tellRunner.apply(port, given) };
}

export const cloudSealingKeys = (ctx: ReadContext) => machineDoorOf(ctx).sealing_keys;

export const tellRunner = (ctx: WriteContext, runnerId: string | null, message: RunnerMessage) =>
  machineDoorOf(ctx).tellRunner(ctx.port, runnerId, message);

/** Whether the runner was revoked. It is refused at every dial-in, so nothing reaches that machine again. */
export async function isOutOfReach(ctx: ReadContext, runnerId: string | null): Promise<boolean> {
  if (runnerId === null) return false;
  const runner = await ctx.trx
    .selectFrom('runners')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', runnerId)
    .executeTakeFirst();
  return runner === undefined || runner.state === 'revoked';
}

/** Has a removal done on the machine too. One that is off does it when it is back, so nothing is refused. */
export async function removeOnRunner(
  ctx: WriteContext,
  runnerId: string | null,
  message: RunnerMessage,
): Promise<'removed' | 'when_back' | 'out_of_reach' | null> {
  if (runnerId === null) return null;
  if (await isOutOfReach(ctx, runnerId)) return 'out_of_reach';
  return (await tellRunner(ctx, runnerId, message)) ? 'removed' : 'when_back';
}
