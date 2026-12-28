/**
 * POST /hooks/github: what GitHub tells the App of. Chapter 12 sections 4.1 and 4.2.
 *
 * GitHub waits 10 seconds for an answer and sends nothing again by itself. So a notice only queues the job that reads,
 * and the daily reading finds what was lost. A job that waits already is not queued twice, so a hundred stars are one
 * reading. What GitHub sends about itself is answered with 204: another try would change nothing.
 */

import { refuse } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  type GitHubNotice,
  readNotice,
} from '../../../../packages/connectors/src/providers/github/notices.ts';
import { asJob } from '../domain/machines/call.ts';
import { seenRepository } from '../domain/sources/store.ts';
import { refused, sendAnswer } from '../server/operations.ts';
import { definePlugin } from '../wiring/define.ts';

/** GitHub cuts a notice at 25 MB. An issue with its whole text is far below this. */
const bodyMost = 5 * 1024 * 1024;
/** GitHub lets a person send a notice again for so long. */
const rememberedSeconds = 3 * 24 * 3600;

const credentialShape = z.record(z.string(), z.unknown());
function partsOf(credential: string | null): Record<string, string> {
  try {
    const parts = credentialShape.parse(JSON.parse(credential ?? '{}'));
    return Object.fromEntries(
      Object.entries(parts).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])),
    );
  } catch {
    // An App without its secret takes no notice: every one is unsigned.
    return {};
  }
}

/** Those that came once, which every header of GitHub does. */
const headersOf = (given: Readonly<Record<string, string | string[] | undefined>>): Headers =>
  new Headers(
    Object.entries(given).flatMap(([name, value]): [string, string][] =>
      typeof value === 'string' ? [[name, value]] : [],
    ),
  );

/** The workflow that the platform proposes, which runs on every release tag (12 section 5.3). */
const installTest = /(?:^|\/)install-test\.ya?ml$/;
/** `v1.5.0`, `cli-2.0`. A run on a branch tests no release. */
const versionTag = /^(?:[^\d]*[^\d.])?\d+(?:\.\d+)+(?:[-+.\w]*)$/;

/** The tag whose install test the notice tells of: a release that came out, or a run of the test that ended. */
function testedTag(notice: GitHubNotice): string | null {
  if (notice.kind === 'release') {
    return notice.change === 'published' && !notice.is_draft ? notice.tag : null;
  }
  if (notice.kind !== 'workflow_run' || notice.change !== 'completed') return null;
  const { workflow, branch } = notice;
  return branch !== null && installTest.test(workflow) && versionTag.test(branch) ? branch : null;
}

type OrgCall = PortCall<Trx> & { readonly orgId: string };

/** The jobs that read what the notice tells of. Answers how many were asked for. */
async function queueFor(call: OrgCall, connectionId: string, notice: GitHubNotice): Promise<number> {
  const { trx, orgId } = call;
  // Its check reads again what the installation may reach, and under which names.
  if (['installation', 'installation_repositories', 'repository'].includes(notice.kind)) {
    await call.enqueue({
      kind: 'connection.health_check',
      payload: { connection_id: connectionId },
      key: `connection.health_check:${connectionId}`,
    });
    return 1;
  }
  const { repository } = notice;
  // What an admin left out of the connection is not read (`connection.update`).
  if (repository === null || (await seenRepository(trx, orgId, repository)) === null) return 0;
  const name = repository.toLowerCase();
  if (notice.kind === 'star') {
    const sources = await trx
      .selectFrom('metric_sources')
      .select('id')
      .where('org_id', '=', orgId)
      .where('source', '=', 'github_repository')
      .where((eb) => eb(eb.fn<string>('lower', ['target']), '=', name))
      .where('is_on', '=', true)
      .execute();
    for (const { id } of sources) {
      await call.enqueue({
        kind: 'collect.github_repository',
        payload: { metric_source_id: id },
        key: `collect.github_repository:${id}`,
      });
    }
    return sources.length;
  }
  const tested = testedTag(notice);
  if (tested === null && !['thread', 'comment', 'release', 'push'].includes(notice.kind)) return 0;
  const sources = await trx
    .selectFrom('product_sources')
    .select(['id', 'product_id'])
    .where('org_id', '=', orgId)
    .where('kind', '=', 'repository')
    .where((eb) => eb(eb.fn<string>('lower', ['repository']), '=', name))
    .where('removed_at', 'is', null)
    .execute();
  let queued = 0;
  for (const { id, product_id } of sources) {
    if (tested !== null) {
      await call.enqueue({
        kind: 'collect.install_test',
        payload: { product_source_id: id, tag: tested },
        key: `collect.install_test:${id}:${tested}`,
      });
      queued += 1;
    }
    if (notice.kind === 'workflow_run') continue;
    // A stable release has the coding agents try the product (10 section 5.6).
    if (notice.kind === 'release' && tested !== null && !notice.is_prerelease) {
      await call.enqueue({
        kind: 'trial.run',
        payload: { product_id, release_tag: tested },
        key: `trial.run:${product_id}:${tested}`,
      });
      queued += 1;
    }
    await call.enqueue({
      kind: 'collect.github_activity',
      payload: { product_source_id: id },
      key: `collect.github_activity:${id}`,
    });
    queued += 1;
  }
  return queued;
}

export default definePlugin({
  routes: ['provider_notice'],
  servers: ['main'],
  async register(app, api) {
    if (api.server !== 'main') return;
    const { database, clock, ids, log, ports, redis } = api;
    app.removeAllContentTypeParsers();
    // The signature is over these very bytes, so nothing reads them before it is checked.
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) =>
      done(null, body),
    );
    const inOrg = <Result>(orgId: string | null, work: Parameters<typeof asJob<Result>>[2]) =>
      asJob(
        { database, clock, ids, jobs: ports.jobs },
        { server: 'main', orgId, jobKind: 'collect.github_activity' },
        work,
      );
    const markOf = (deliveryId: string) => `hooks:github:${deliveryId}`;

    /** Without Redis a notice that came twice is read twice, and the second reading finds nothing new. */
    async function isRepeated(deliveryId: string): Promise<boolean> {
      try {
        return (await redis.exists(markOf(deliveryId))) === 1;
      } catch (error) {
        log.warn({ err: error }, 'It is not known whether a notice came before');
        return false;
      }
    }
    async function remember(deliveryId: string): Promise<void> {
      try {
        await redis.set(markOf(deliveryId), '1', 'EX', rememberedSeconds);
      } catch (error) {
        log.warn({ err: error }, 'A notice could not be remembered');
      }
    }

    /**
     * Member OAuth authorization revocation carries `installation_id: null`. Locate matching member-slot
     * credentials across orgs that are readable in the current context and fall back open API tasks to by-hand.
     */
    async function revokeMemberAuthorization(login: string): Promise<number> {
      const normalized = login.trim().toLowerCase();
      if (normalized === '') return 0;
      const handleWithAt = `@${normalized}`;
      const matched = await inOrg(null, async ({ trx }) => {
        const { rows } = await sql<{ org_id: string; connection_id: string; membership_id: string | null }>`
          select cs.org_id, cs.connection_id, cs.membership_id
          from connection_secrets cs
          join connections c on c.org_id = cs.org_id and c.id = cs.connection_id
          where cs.slot = 'member'
            and c.provider = 'github'
            and c.state <> 'removed'
            and (
              lower(cs.label) in (${normalized}, ${handleWithAt})
              or lower(coalesce(c.external_name, '')) in (${normalized}, ${handleWithAt})
              or exists (
                select from accounts a
                join venues v on v.id = a.venue_id
                where a.org_id = cs.org_id
                  and v.network = 'github'
                  and a.removed_at is null
                  and a.owner_id = cs.membership_id
                  and lower(a.handle) in (${normalized}, ${handleWithAt})
              )
            )`.execute(trx);
        return rows;
      });
      let revoked = 0;
      for (const { org_id, connection_id, membership_id } of matched) {
        await inOrg(org_id, async (call) => {
          const deleted = await call.trx
            .deleteFrom('connection_secrets')
            .where('org_id', '=', org_id)
            .where('connection_id', '=', connection_id)
            .where('slot', '=', 'member')
            .$if(membership_id !== null, (query) => query.where('membership_id', '=', membership_id))
            .returning('id')
            .execute();
          if (deleted.length === 0) return;
          revoked += deleted.length;
          if (membership_id !== null) {
            await call.trx
              .updateTable('tasks')
              .set({ route: 'by_hand', queue_group: 'post_by_hand' })
              .where('org_id', '=', org_id)
              .where('route', '=', 'api')
              .where('kind', '=', 'oss.issue_reply')
              .where('owner_id', '=', membership_id)
              .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held'])
              .execute();
          }
          await call.enqueue({
            kind: 'connection.health_check',
            payload: { connection_id },
            key: `connection.health_check:${connection_id}`,
          });
        });
      }
      return revoked;
    }

    /** Two organizations may have connected the same installation. */
    async function act(notice: GitHubNotice): Promise<number> {
      if (notice.kind === 'authorization_revoked') {
        return revokeMemberAuthorization(notice.login);
      }
      const { installation_id } = notice;
      if (installation_id === null) return 0;
      const { rows } = await inOrg(null, ({ trx }) =>
        sql<{ org_id: string; connection_id: string }>`
          select org_id, connection_id from app.connections_by_external('github', ${installation_id})`.execute(
          trx,
        ),
      );
      let queued = 0;
      for (const { org_id, connection_id } of rows) {
        queued += await inOrg(org_id, (call) => queueFor({ ...call, orgId: org_id }, connection_id, notice));
      }
      return queued;
    }

    app.post('/hooks/github', { bodyLimit: bodyMost }, async (request, reply) => {
      const platformApp = await inOrg(null, (call) =>
        ports.secrets.openPlatformApp(call, { provider: 'github' }),
      );
      const read = readNotice({
        headers: headersOf(request.headers),
        body: Buffer.isBuffer(request.body) ? request.body : new Uint8Array(),
        app: partsOf(platformApp?.credential ?? null),
      });
      if (!read.ok) {
        if (read.reason === 'unsigned') {
          return sendAnswer(reply, refused(refuse.invalid('signature', read.message))).code(401);
        }
        log.warn({ reason: read.reason }, read.message);
        return reply.code(204).send();
      }
      const { notice } = read;
      const { delivery_id, event } = notice;
      if (await isRepeated(delivery_id)) return reply.code(204).send();
      const queued = await act(notice);
      // Only once its jobs are queued: a notice that failed here can be sent again by hand.
      await remember(delivery_id);
      log.info({ delivery_id, event, queued }, 'A notice of GitHub');
      return reply.code(204).send();
    });
  },
});
