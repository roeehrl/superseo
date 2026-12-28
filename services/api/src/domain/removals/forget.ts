/**
 * What a removal takes away outside the database: the film of a recording in the file store, and what lies on the
 * machine of a runner or with the cloud broker. Chapter 24 sections 4 and 10. A change that was refused after it
 * had told a machine could not bring back what the machine deleted. So the change queues `browser.forget` in its
 * own transaction, and the job does the rest once the change is there.
 */
import type { BrowserPort, FileStore, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { isOutOfReach, tellRunner } from '../browser/door.ts';
import { profilesToForget } from '../browser/profiles.ts';
import type { RunnerMessage } from '../browser/protocol.ts';

export const forgottenKinds = ['recording', 'browser_profile', 'vault_entry'] as const;

/** The payload of `browser.forget`, beside its organization. */
export interface ToForget {
  readonly record_kind: (typeof forgottenKinds)[number];
  readonly record_id: string;
  /** The runner whose machine holds it. Null: the cloud. */
  readonly runner_id: string | null;
  /** The film of a recording in the file store. The row no longer has its key. */
  readonly file_key: string | null;
}

/** What an answer says of a runner's machine. Null: nothing of it was on one. */
export type OnRunner = 'being_removed' | 'out_of_reach' | null;

export async function queueForget(ctx: WriteContext, gone: ToForget): Promise<OnRunner> {
  // Nothing reaches the machine of a revoked runner, so there is nothing to queue for it.
  if (await isOutOfReach(ctx, gone.runner_id)) return 'out_of_reach';
  // The secret of a cloud broker is with the platform, and went with its row.
  if (messageOf(gone) === null && gone.file_key === null) return null;
  await ctx.enqueue({
    kind: 'browser.forget',
    payload: { ...gone },
    key: `browser.forget:${gone.record_id}`,
  });
  return gone.runner_id === null ? null : 'being_removed';
}

/** Whether it still has to go. A sign-in that a person has made anew since the reset stays. */
async function isGone({ trx, orgId }: PortCall<Trx>, gone: ToForget): Promise<boolean> {
  const org_id = orgId ?? '';
  const id = gone.record_id;
  switch (gone.record_kind) {
    case 'browser_profile': {
      const { runner_id: runnerId } = gone;
      const place = runnerId === null ? null : { orgId: org_id, runnerId };
      return (await profilesToForget(trx, place, [id])).length > 0;
    }
    case 'recording': {
      const row = await trx
        .selectFrom('recordings')
        .select('state')
        .where('org_id', '=', org_id)
        .where('id', '=', id)
        .executeTakeFirst();
      return row === undefined || row.state === 'deleted';
    }
    case 'vault_entry': {
      const row = await trx
        .selectFrom('vault_entries')
        .select('id')
        .where('org_id', '=', org_id)
        .where('id', '=', id)
        .executeTakeFirst();
      return row === undefined;
    }
  }
}

/** Null: the cloud broker holds nothing of the kind. A film is in the file store, and a secret is with the platform. */
function messageOf({ record_kind, record_id, runner_id }: ToForget): RunnerMessage | null {
  if (record_kind === 'browser_profile') return { kind: 'profile_reset', profile_id: record_id };
  if (runner_id === null) return null;
  return record_kind === 'recording'
    ? { kind: 'recording_delete', recording_id: record_id }
    : { kind: 'vault_remove', vault_entry_id: record_id };
}

export interface ForgetParts {
  /** One transaction of the organization. */
  inOrg<Result>(work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result>;
  readonly ports: { readonly files: FileStore; readonly browser: BrowserPort<Trx> };
}

/**
 * The work of `browser.forget`. `when_back`: the machine is off or gave no answer. It names what it holds when it
 * dials in, and is told then what of it has to go, so nobody has to come back for it. A second run does no harm.
 */
export async function forgetStored(
  { inOrg, ports }: ForgetParts,
  gone: ToForget,
): Promise<'removed' | 'when_back' | 'stays'> {
  const checked = await inOrg(async (call) => ({
    remove: await isGone(call, gone),
    orgId: call.orgId ?? '',
  }));
  if (!checked.remove) return 'stays';
  if (gone.file_key !== null) {
    const prefix = `org/${checked.orgId}/`;
    if (
      checked.orgId === '' ||
      !gone.file_key.startsWith(prefix) ||
      gone.file_key.split('/').includes('..')
    ) {
      throw new Error('Refused to remove a file outside its organization');
    }
    await ports.files.remove(gone.file_key);
  }
  const message = messageOf(gone);
  if (message === null) return 'removed';
  const isDone = await inOrg((port) =>
    // The two fields that it reads of the context of a handler, which a job has not.
    tellRunner(
      { browser: ports.browser, port } as Pick<WriteContext, 'browser' | 'port'> as WriteContext,
      gone.runner_id,
      message,
    ),
  );
  return isDone ? 'removed' : 'when_back';
}
