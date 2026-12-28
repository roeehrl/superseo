import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/release';
import { json } from '@superseo/db';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { checkPublishing, runnersOffered } from '../../domain/fleet/publish.ts';
import { keyFingerprint, releaseKeysKey, writeReleaseKeys } from '../../domain/fleet/release-keys.ts';
import { liveReleases, type ReleaseRow, showReleases } from '../../domain/fleet/releases.ts';
import { holdSetting } from '../../domain/fleet/settings.ts';
import { newestFor, readRunnerReleases } from '../../domain/fleet/versions.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';

async function show(ctx: ReadContext, row: ReleaseRow) {
  const [release] = await showReleases(ctx, [row]);
  if (release === undefined) throw refuse.notFound('release');
  return release;
}

/** A release of the runner that is offered. Nothing else can be withdrawn. */
async function findOffered(ctx: ReadContext, id: string): Promise<ReleaseRow> {
  const row = await ctx.trx.selectFrom('releases').selectAll().where('id', '=', id).executeTakeFirst();
  if (row === undefined) throw refuse.notFound('release');
  if (row.kind !== 'runner') {
    throw refuse.invalid(
      'release_id',
      'Only a release of the runner is on a channel. A server is rolled back.',
    );
  }
  if (row.state !== 'offered') {
    throw refuse.state('withdrawn', 'No runner is offered it any more.', 'release.get');
  }
  return row;
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

export default adminRoutes(contracts, {
  'release.list': {
    async run(ctx, input) {
      const { kinds, since } = input;
      const rows = await ctx.trx
        .selectFrom('releases')
        .selectAll()
        .$if(kinds !== undefined, (query) => query.where('kind', 'in', [...(kinds ?? [])]))
        .$if(since !== undefined, (query) => query.where('released_at', '>=', new Date(since ?? 0)))
        .where(isAfter('released_at', 'id', readCursor(input.cursor)))
        .orderBy('released_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const { items, next_cursor } = toPage(
        rows,
        input.limit,
        (row) => [row.released_at, row.id],
        (row) => row,
      );
      return { items: await showReleases(ctx, items), next_cursor, live: await liveReleases(ctx) };
    },
  },

  'release.get': {
    async run(ctx, input) {
      const row = await ctx.trx
        .selectFrom('releases')
        .selectAll()
        .where('id', '=', input.release_id)
        .executeTakeFirst();
      if (row === undefined) throw refuse.notFound('release');
      const release = await show(ctx, row);
      const previous = await ctx.trx
        .selectFrom('releases')
        .select(['id', 'version', 'commit_sha', 'released_at'])
        .where('kind', '=', row.kind)
        .where('channel', 'is not distinct from', row.channel)
        .where(isAfter('released_at', 'id', [row.released_at.toISOString(), row.id]))
        .orderBy('released_at', 'desc')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst();
      return { ...release, signature: row.signature, previous: previous ?? null };
    },
  },

  'release.record': {
    async run(ctx, input) {
      const row = await ctx.trx
        .insertInto('releases')
        .values({
          id: ctx.ids.next(),
          kind: input.kind,
          version: input.version,
          commit_sha: input.commit_sha,
          images: json(input.images),
          migrations: input.migrations,
          notes: input.notes,
          is_rollback: input.is_rollback,
          parity_passed_at: input.parity_passed_at ?? null,
          released_by: ctx.who.identity_id,
          released_at: ctx.now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      ctx.record({ kind: 'release', id: row.id, name: `${row.kind} ${row.version}` });
      ctx.audit({
        details: { kind: row.kind, commit_sha: row.commit_sha, is_rollback: row.is_rollback },
      });
      return show(ctx, row);
    },
  },

  'release.runner_publish': {
    async would(ctx, input) {
      const { newKey, releases } = await checkPublishing(ctx, input);
      const { version, channel } = input;
      const count = await runnersOffered(ctx, channel, releases, version);
      const said = `Offers ${version} on ${channel}, signed with ${input.signing_key_id}. ${counted(count, 'runner')} would update to it when nothing runs on it.`;
      if (newKey === null) return { what: said };
      const vouched = newKey.signed_by === null ? 'it is the first one' : `${newKey.signed_by} signed it`;
      return {
        what: `${said} The key is new, and ${vouched}. Its fingerprint is ${keyFingerprint(newKey)}: compare it with the one in the image of the runner.`,
      };
    },
    async run(ctx, input) {
      // One release at a time: the keys and the newest version on the channel are read before they are written.
      await holdSetting(ctx, releaseKeysKey);
      const { keys, newKey } = await checkPublishing(ctx, input);
      if (newKey !== null) await writeReleaseKeys(ctx, keys);
      const row = await ctx.trx
        .insertInto('releases')
        .values({
          id: ctx.ids.next(),
          kind: 'runner',
          version: input.version,
          commit_sha: input.commit_sha,
          images: json(input.images),
          notes: input.notes,
          channel: input.channel,
          signature: input.signature,
          signing_key_id: input.signing_key_id,
          state: 'offered',
          released_by: ctx.who.identity_id,
          released_at: ctx.now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      ctx.record({ kind: 'release', id: row.id, name: `runner ${row.version} on ${input.channel}` });
      ctx.audit({
        details: {
          version: row.version,
          channel: row.channel,
          commit_sha: row.commit_sha,
          signing_key_id: row.signing_key_id,
          ...(newKey === null ? {} : { new_key: keyFingerprint(newKey) }),
        },
      });
      return show(ctx, row);
    },
  },

  'release.runner_withdraw': {
    async would(ctx, input) {
      const row = await findOffered(ctx, input.release_id);
      const { runner } = await show(ctx, row);
      const channel = row.channel ?? '';
      const left = (await readRunnerReleases(ctx.trx)).filter(
        (release) => release.version !== row.version || release.channel !== channel,
      );
      const then = newestFor(channel, left);
      return {
        what: `Offers ${row.version} on ${channel} no more. ${then === undefined ? 'Nothing is offered there then.' : `${then.version} is the newest there then.`} ${counted(runner?.runners ?? 0, 'runner')} on it now keep it until a newer release is offered.`,
      };
    },
    async run(ctx, input) {
      const { id, version, channel } = await findOffered(ctx, input.release_id);
      await ctx.transition({ table: 'releases', id, from: ['offered'], to: 'withdrawn' });
      ctx.record({ kind: 'release', id, name: `runner ${version} on ${channel}` });
      ctx.audit({
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        details: { version, channel },
      });
      const row = await ctx.trx
        .selectFrom('releases')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirstOrThrow();
      return show(ctx, row);
    },
  },
});
