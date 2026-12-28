/**
 * What `browser.forget` does with a machine that holds something that was removed. `forgetStored` says what has to
 * go and whom to tell. The machine is asked here, once its transaction is over, and the ways in which it can fail
 * are told apart: one that is off learns it at its next dial-in, and one that is on has to be asked again.
 */
import { type BrokerPlace, NoBrokerError, placeOf } from '@superseo/api/domain/browser/brokers';
import { isOutOfReach, type MachineDoor } from '@superseo/api/domain/browser/door';
import type { WholeBrowserPort } from '@superseo/api/domain/browser/port';
import { forgetStored, type ToForget } from '@superseo/api/domain/removals/forget';
import type { BrowserPort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { ReadContext } from '../api.ts';
import type { JobContext } from '../context.ts';

type Message = Parameters<MachineDoor['tellRunner']>[2];

const answersWithin = 10_000;
/** Three beats. A socket whose process died says nothing of its end, and is taken for gone after them. */
const silence = 30_000;

/**
 * `when_back`: the machine is off, and is told when it dials in. `in_use`: a session holds the sign-in that was reset.
 * What lies in its place is void until the session writes back, so whether it has to go is known at its end.
 */
export type Forgotten = 'removed' | 'when_back' | 'stays' | 'in_use';

/** Whether the sign-in was reset, and nothing was written since. */
const isVoid = (ctx: JobContext, orgId: string, profileId: string): Promise<boolean> =>
  ctx.inOrg(orgId, async ({ trx }) => {
    const profile = await trx
      .selectFrom('browser_profiles')
      .select(['revision', 'reset_revision'])
      .where('org_id', '=', orgId)
      .where('id', '=', profileId)
      .executeTakeFirst();
    if (profile === undefined) return false;
    const reset = Number(profile.reset_revision);
    return reset > 0 && Number(profile.revision) <= reset;
  });

/** Throws where the machine is on, and did not delete it or did not answer. */
async function tell(
  brokers: WholeBrowserPort['brokers'],
  place: BrokerPlace,
  { kind, ...args }: Message,
): Promise<'removed' | 'when_back'> {
  try {
    await brokers.ask(place, kind, args as never, { waits_ms: answersWithin, grace_ms: 0 });
    return 'removed';
  } catch (error) {
    if (error instanceof NoBrokerError || (await brokers.goneSince(place, silence)) !== null) {
      return 'when_back';
    }
    throw error;
  }
}

export async function forget(ctx: JobContext, orgId: string, gone: ToForget): Promise<Forgotten> {
  const browser = ctx.ports.browser as WholeBrowserPort;
  const toTell: Message[] = [];
  const door: BrowserPort<Trx> & MachineDoor = {
    command: (...given) => browser.command(...given),
    sealing_keys: browser.sealing_keys,
    /** Only notes it, because the transaction of the caller is open. */
    async tellRunner({ trx, orgId: of }, runnerId, message) {
      if (await isOutOfReach({ trx, orgId: of } as ReadContext, runnerId)) return false;
      toTell.push(message);
      return true;
    },
  };
  const answer = await forgetStored(
    { inOrg: (work) => ctx.inOrg(orgId, work), ports: { files: ctx.ports.files, browser: door } },
    gone,
  );
  // A sign-in that is void stays for one reason only: a session that is live holds it.
  if (answer === 'stays' && gone.record_kind === 'browser_profile') {
    return (await isVoid(ctx, orgId, gone.record_id)) ? 'in_use' : 'stays';
  }
  const [message] = toTell;
  return message === undefined ? answer : tell(browser.brokers, placeOf(gone.runner_id), message);
}
