/** A runner's row as its connection changes it. Chapter 24 section 11. A runner has no state machine. */
import type { MachineAbout, MachineHealth, UpdateResult } from '@superseo/browser-protocol';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { z } from 'zod';

const day = 24 * 60 * 60_000;
/** The picture of its heartbeats goes back so far (27 section 16). */
const periodsKept = 28 * day;
const periodsSchema = z.array(z.object({ from: z.string(), until: z.string().nullable() }));

interface Off {
  readonly offline_since: Date | null;
  readonly offline_periods: unknown;
}

function periodsWith(row: Off, until: Date) {
  const oldest = until.getTime() - periodsKept;
  const before = periodsSchema.parse(row.offline_periods);
  const last =
    row.offline_since === null ? [] : [{ from: row.offline_since.toISOString(), until: until.toISOString() }];
  return [...before, ...last].filter(({ until: end }) => end !== null && Date.parse(end) > oldest);
}

/** `runners.last_update` as the app shows it. Why it did not stay goes to the security list, where it has to. */
const updateColumn = ({ reason: _, ...result }: UpdateResult) => json(result as JsonObject);

/** Whether a release was refused because nobody whom the machine knows had signed it (24 section 16). */
const isFalseRelease = ({ stayed, reason }: UpdateResult) =>
  !stayed && (reason === 'bad_signature' || reason === 'unknown_key');

/** The same result may be told twice: in a report and at the next dial-in. */
const isTold = (result: UpdateResult, before: unknown) => {
  const known = updateKnown.safeParse(before);
  return known.success && known.data.version === result.version && known.data.at === result.at;
};
const updateKnown = z.object({ version: z.string(), at: z.string() });

export const aboutColumns = (about: MachineAbout) => ({
  image_kind: about.image_kind,
  version: about.version,
  release_digest: about.release_digest,
  release_key_id: about.release_key_id,
  signature_ok: about.signature_ok,
  release_installed_at: about.installed_at,
  ...(about.last_update === null ? {} : { last_update: updateColumn(about.last_update) }),
  health: json(about.health as JsonObject),
});

export interface CameOnline {
  readonly orgId: string;
  readonly runnerId: string;
  readonly about: MachineAbout;
  readonly sealingKey: Uint8Array;
  readonly address: string;
  readonly now: Date;
}

/**
 * It dialled in. An address that it never came from before is put on the security list. The key that secrets are
 * sealed to is the one that was enrolled: with a stolen first key alone nobody puts their own in its place.
 */
export async function comeOnline(
  trx: Trx,
  given: CameOnline,
): Promise<{ label: string; refused_a_release: boolean } | 'other_sealing_key' | null> {
  const { orgId, runnerId, now, address } = given;
  const row = await trx
    .selectFrom('runners')
    .select([
      'label',
      'state',
      'sealing_key',
      'last_update',
      'last_address',
      'online_since',
      'offline_since',
      'offline_periods',
    ])
    .where('org_id', '=', orgId)
    .where('id', '=', runnerId)
    .forUpdate()
    .executeTakeFirst();
  if (row?.state !== 'enrolled') return null;
  // One that was enrolled before machines had this key brings its first.
  if (row.sealing_key !== null && !row.sealing_key.equals(given.sealingKey)) return 'other_sealing_key';
  await trx
    .updateTable('runners')
    .set({
      ...aboutColumns(given.about),
      sealing_key: Buffer.from(given.sealingKey),
      last_seen_at: now,
      last_address: address,
      online_since: row.online_since ?? now,
      offline_since: null,
      offline_periods: json(periodsWith(row, now)),
    })
    .where('org_id', '=', orgId)
    .where('id', '=', runnerId)
    .execute();
  // The column shows an address with its mask where it has one.
  if (row.last_address !== null && row.last_address.split('/')[0] !== address) {
    await trx
      .insertInto('security_events')
      .values({
        org_id: orgId,
        at: now,
        kind: 'runner_new_address',
        record_kind: 'runner',
        record_id: runnerId,
      })
      .execute();
  }
  const { last_update } = given.about;
  return {
    label: row.label,
    refused_a_release:
      last_update !== null && isFalseRelease(last_update) && !isTold(last_update, row.last_update),
  };
}

/** What became of a release. True: it was refused as a false one, and that is news. */
export async function keepUpdate(
  trx: Trx,
  { orgId, runnerId, result }: { orgId: string; runnerId: string; result: UpdateResult },
): Promise<boolean> {
  const row = await trx
    .selectFrom('runners')
    .select('last_update')
    .where('org_id', '=', orgId)
    .where('id', '=', runnerId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return false;
  // Two results may be told at once, and the app shows the newer one.
  const before = updateKnown.safeParse(row.last_update);
  if (!before.success || Date.parse(before.data.at) <= Date.parse(result.at)) {
    await trx
      .updateTable('runners')
      .set({ last_update: updateColumn(result) })
      .where('org_id', '=', orgId)
      .where('id', '=', runnerId)
      .execute();
  }
  // A machine reports each result once. Only a dial-in repeats one.
  return isFalseRelease(result);
}

/**
 * Each answered beat. It also takes back what another process noted while the machine was dialling in. False: the
 * runner is not enrolled any more, and its socket has to go.
 */
export async function gaveSign(
  trx: Trx,
  given: { orgId: string; runnerId: string; now: Date; health: MachineHealth; round_trip_ms: number },
): Promise<boolean> {
  const { orgId, runnerId, now } = given;
  const row = await trx
    .selectFrom('runners')
    .select(['online_since', 'offline_since', 'offline_periods'])
    .where('org_id', '=', orgId)
    .where('id', '=', runnerId)
    .where('state', '=', 'enrolled')
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return false;
  await trx
    .updateTable('runners')
    .set({
      last_seen_at: now,
      health: json(given.health as JsonObject),
      round_trip_ms: given.round_trip_ms,
      ...(row.online_since === null
        ? { online_since: now, offline_since: null, offline_periods: json(periodsWith(row, now)) }
        : {}),
    })
    .where('org_id', '=', orgId)
    .where('id', '=', runnerId)
    .execute();
  return true;
}

/** It has been silent for longer than the platform waits. */
export async function goOffline(trx: Trx, orgId: string, runnerId: string, since: Date): Promise<void> {
  await trx
    .updateTable('runners')
    .set({ online_since: null, offline_since: since })
    .where('org_id', '=', orgId)
    .where('id', '=', runnerId)
    .where('online_since', 'is not', null)
    .execute();
}
