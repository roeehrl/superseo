/**
 * Enrolling the machine (24 section 11): the person types the one-time code from the app, the machine makes its keys
 * and sends the public halves with the code. What this leaves is the file of `identity.ts`, and the runner beside it
 * sees that and dials in.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import {
  type BrokerAsks,
  brokerAsks,
  createMachineLink,
  FaultError,
  type Handlers,
  type LinkState,
  type MachineAbout,
  type OpenSocket,
  type Welcome,
} from '@superseo/browser-protocol';
import type { Measured } from '../place/place.ts';
import type { Identity, IdentityStore } from './identity.ts';

/** For the person at the machine. */
export class NotEnrolledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotEnrolledError';
  }
}

const waitsMs = 45_000;
/** It is there for a second, and does nothing for anybody. */
const handlers = Object.fromEntries(
  Object.keys(brokerAsks).map((name) => [
    name,
    () => {
      throw new FaultError('state', 'This machine is being enrolled');
    },
  ]),
) as unknown as Handlers<BrokerAsks>;

const words: Partial<Record<Extract<LinkState, { is: 'ended' }>['why'], string>> = {
  code_unknown: 'This code is wrong, or it was used already. Make a new one on Accounts.',
  code_expired: 'This code has run out: it lasts 10 minutes. Make a new one on Accounts.',
  no_room:
    'The plan has no room for one more runner. Revoke one on Accounts, or ask for a larger plan, and use this code again.',
  version: 'This runner is too old, or too new, for the platform. Install the newest release.',
};

export async function enroll(options: {
  readonly store: IdentityStore;
  readonly code: string;
  readonly origin: string;
  readonly socket: OpenSocket;
  readonly about: Omit<MachineAbout, Measured | 'last_update'>;
  readonly clock: Clock;
  readonly newId: () => string;
}): Promise<NonNullable<Welcome['runner']>> {
  const { store, origin, socket, about, clock, newId } = options;
  const code = options.code.trim();
  if (code.replace(/[^0-9a-z]/gi, '').length < 8) {
    throw new NotEnrolledError('A code looks like ABCD-EFGH-JKMN.');
  }
  const before = store.read();
  if (before !== null && before.runner !== null) {
    throw new NotEnrolledError(
      `This machine is enrolled already, as "${before.runner.label}". Revoke it on Accounts first: that deletes its sign-ins.`,
    );
  }

  /** One dial-in. Answers how the platform took it. */
  async function dial(identity: Identity, enroll_code: string | undefined) {
    const tooLate = new AbortController();
    let taken: Welcome | null = null;
    const link = createMachineLink({
      dialer: 'runner',
      origin,
      open: socket,
      identity: identity.identity,
      sealing_key: identity.sealing.public_key,
      about: () => ({ ...about, last_update: null, health: {}, sessions_most: null, is_draining: false }),
      sessions: () => [],
      holds: () => ({ profile_ids: [], vault_entry_ids: [], recording_ids: [] }),
      enroll_code,
      handlers,
      clock,
      newId,
      onState(state) {
        if (state.is !== 'up') return;
        taken = state.welcome;
        link.stop();
      },
      onError() {},
    });
    void clock.wait(waitsMs, tooLate.signal).then(
      () => link.stop(),
      () => {},
    );
    const end = await link.run();
    tooLate.abort();
    return { taken: taken as Welcome | null, why: end.is === 'ended' ? end.why : 'stopped' };
  }

  const identity = before ?? (await store.make());
  // Keys that are here without a name were sent once, and the answer may have been lost: then they are known.
  let answer = before === null ? null : await dial(identity, undefined);
  if (answer?.taken?.runner == null && (answer === null || answer.why === 'unknown_key')) {
    answer = await dial(identity, code);
  }
  const { taken, why } = answer;
  if (taken === null || taken.runner === null) {
    throw new NotEnrolledError(
      why === 'stopped'
        ? `${origin} did not answer. The machine needs the internet, outbound, on port 443.`
        : (words[why] ?? `The platform did not take this machine: ${why.replaceAll('_', ' ')}.`),
    );
  }
  const { runner } = taken;
  // From here on a key of the platform is believed only when one of these vouches for it.
  const pass_keys = taken.pass_keys.map(({ id, public_key }) => ({ id, public_key }));
  await store.enrolled(identity, { ...runner, enrolled_at: clock.now().toISOString(), pass_keys });
  return runner;
}
