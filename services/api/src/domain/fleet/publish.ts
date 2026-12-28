/**
 * Whether a release of the runner may be offered on a channel. Chapter 24 section 11: it is signed away from the
 * server, it begins on `early`, and it goes on `stable` after some days there with no failed check.
 */
import { type AdminInput, refuse } from '@superseo/api-contract/ops';
import { signedReleaseText } from '@superseo/api-contract/ops/admin/release';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { readRunnerPolicy } from './policy.ts';
import { checkSignature, type ReleaseKey, readReleaseKeys, withNewKey } from './release-keys.ts';
import type { ReleaseRow } from './releases.ts';
import { compareVersions, newestFor, type RunnerRelease, readRunnerReleases } from './versions.ts';

export type Publishing = AdminInput<'release.runner_publish'>;

const day = 24 * 60 * 60_000;
const imagesSchema = z.record(z.string(), z.string());

/** The one text of a set of images, whatever order they were named in. */
const imagesText = (images: Readonly<Record<string, string>>) => signedReleaseText({ version: '', images });

/** How many runners said that this version did not stay, or that its signature did not check there. */
async function failuresOf(ctx: ReadContext, version: string): Promise<number> {
  const failed: RawBuilder<boolean> = sql<boolean>`(
    (last_update ->> 'version' = ${version} and last_update ->> 'stayed' = 'false')
    or (version = ${version} and signature_ok = false))`;
  const { count } = await ctx.trx
    .selectFrom('runners')
    .select(sql<number>`count(*)::integer`.as('count'))
    .where('state', '=', 'enrolled')
    .where(failed)
    .executeTakeFirstOrThrow();
  return count;
}

async function mayGoStable(
  ctx: ReadContext,
  version: string,
  rows: readonly ReleaseRow[],
  earlyDays: number,
): Promise<void> {
  // With nothing on `stable` there is no runner whose work a bad release could stop.
  if (!rows.some(({ channel, state }) => channel === 'stable' && state === 'offered')) return;
  const early = rows.find(
    (row) => row.version === version && row.channel === 'early' && row.state === 'offered',
  );
  if (early === undefined && earlyDays > 0) {
    throw refuse.guardrail(
      'early',
      `Offer ${version} on early first. It goes on stable after ${earlyDays} days there with no failed check.`,
    );
  }
  const ends = early === undefined ? ctx.now : new Date(early.released_at.getTime() + earlyDays * day);
  if (ends > ctx.now) {
    throw refuse.guardrail(
      'early',
      `${version} is on early until ${ends.toISOString().slice(0, 16).replace('T', ' ')} UTC. It can go on stable then.`,
    );
  }
  const failures = await failuresOf(ctx, version);
  if (failures > 0) {
    throw refuse.guardrail(
      'early',
      `${version} failed its check on ${failures === 1 ? 'one runner' : `${failures} runners`}. Withdraw it, and give the corrected one a new version.`,
      { screen: 'AdminRunners' },
    );
  }
}

export interface Checked {
  /** The keys as they are after this release, and whether one of them is new. */
  readonly keys: readonly ReleaseKey[];
  readonly newKey: ReleaseKey | null;
  readonly releases: readonly RunnerRelease[];
}

/** Refuses what may not be offered. It writes nothing, so it also says what would happen. */
export async function checkPublishing(ctx: ReadContext, input: Publishing): Promise<Checked> {
  const { version, channel, images, signing_key_id, signature, new_key } = input;
  const known = await readReleaseKeys(ctx.trx);
  const keys = new_key === undefined ? known : withNewKey(known, signing_key_id, new_key, ctx.now);
  const key = checkSignature(keys, {
    signing_key_id,
    signature,
    text: signedReleaseText({ version, images }),
  });
  const rows = await ctx.trx.selectFrom('releases').selectAll().where('kind', '=', 'runner').execute();
  const same = rows.filter((row) => row.version === version);
  if (same.some(({ state }) => state === 'withdrawn')) {
    throw refuse.state('withdrawn', `Give the corrected release a version after ${version}.`, 'release.list');
  }
  if (same.some((row) => row.channel === channel)) {
    throw refuse.state('offered', `${version} is on ${channel} already.`, 'release.list');
  }
  const other = same.find(
    (row) =>
      row.commit_sha !== input.commit_sha ||
      imagesText(imagesSchema.parse(row.images)) !== imagesText(images),
  );
  if (other !== undefined) {
    throw refuse.invalid(
      'images',
      `${version} is on ${other.channel} with another commit or other images. One version is one release.`,
    );
  }
  const releases = await readRunnerReleases(ctx.trx);
  const newest = releases
    .filter((release) => release.state === 'offered' && release.channel === channel)
    .sort((a, b) => compareVersions(b.version, a.version))[0];
  if (newest !== undefined && compareVersions(version, newest.version) < 0) {
    throw refuse.invalid('version', `${channel} already offers ${newest.version}, which is newer.`);
  }
  const { policy } = await readRunnerPolicy(ctx.trx);
  if (policy.oldest_release !== null && compareVersions(version, policy.oldest_release) < 0) {
    throw refuse.invalid('version', `Work goes to ${policy.oldest_release} and newer.`);
  }
  if (channel === 'stable') await mayGoStable(ctx, version, rows, policy.early_days);
  return { keys, newKey: known.some(({ id }) => id === key.id) ? null : key, releases };
}

/** How many enrolled runners a channel reaches: `early` its own, `stable` those of both, and neither a pinned one. */
export async function runnersOffered(
  ctx: ReadContext,
  channel: string,
  releases: readonly RunnerRelease[],
  version: string,
): Promise<number> {
  const rows = await ctx.trx
    .selectFrom('runners')
    .select(['update_channel', 'version', sql<number>`count(*)::integer`.as('count')])
    .where('state', '=', 'enrolled')
    .where('update_channel', 'in', channel === 'stable' ? ['stable', 'early'] : ['early'])
    .groupBy(['update_channel', 'version'])
    .execute();
  const after = [...releases, { version, channel, state: 'offered', released_at: ctx.now } as const];
  return rows
    .filter(
      (row) =>
        newestFor(row.update_channel, after)?.version === version &&
        (row.version === null || compareVersions(row.version, version) < 0),
    )
    .reduce((sum, { count }) => sum + count, 0);
}
