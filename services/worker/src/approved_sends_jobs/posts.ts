/** A post or an answer on a network, through its API. Chapter 13 sections 3 and 5.8, chapter 19 section 7. */
import { seenRepository } from '@superseo/api/domain/sources/store';
import type { ApprovalRow } from '@superseo/api/release';
import { ConnectorError } from '@superseo/connectors';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import type { Carrier, Placed } from '../sending/index.ts';
import { folded, networks, type Outgoing, wordsOf } from './networks.ts';
import {
  cannot,
  networkName,
  type Picture,
  type Posted,
  picturesOf,
  recordPost,
  type TextPayload,
} from './shared.ts';

export interface Post {
  readonly payload: TextPayload;
  readonly connection_id: string | null;
  /** Whose own sign-in at GitHub writes. Null where the connection is the account's itself. */
  readonly membership_id: string | null;
  readonly handle: string;
  readonly pictures: readonly Picture[];
  readonly is_assisted: boolean;
  readonly answered: string | null;
}

export async function readPost(ctx: WriteContext, row: ApprovalRow): Promise<Post> {
  const { trx, orgId } = ctx;
  const payload = row.payload as unknown as TextPayload;
  const account =
    row.account_id === null
      ? undefined
      : await trx
          .selectFrom('accounts')
          .select(['connection_id', 'owner_id', 'handle', 'github_login'])
          .where('org_id', '=', orgId)
          .where('id', '=', row.account_id)
          .executeTakeFirst();
  const isGithub = payload.venue.network === 'github';
  const target =
    payload.route === 'pull_request' &&
    payload.fields?.list_action === 'insert_entry' &&
    typeof payload.fields.fork === 'string'
      ? payload.fields.fork
      : payload.venue.community;
  const seen =
    isGithub && account?.connection_id == null && target !== null
      ? await seenRepository(trx, orgId, target)
      : null;
  const written = await trx
    .selectFrom('draft_versions as v')
    .innerJoin('draft_versions as own', (join) =>
      join.onRef('own.org_id', '=', 'v.org_id').onRef('own.draft_id', '=', 'v.draft_id'),
    )
    .innerJoin('drafts as d', (join) =>
      join.onRef('d.org_id', '=', 'v.org_id').onRef('d.id', '=', 'v.draft_id'),
    )
    .leftJoin('tasks as t', (join) => join.onRef('t.org_id', '=', 'd.org_id').onRef('t.id', '=', 'd.task_id'))
    .leftJoin('opportunities as o', (join) =>
      join.onRef('o.org_id', '=', 't.org_id').onRef('o.id', '=', 't.opportunity_id'),
    )
    .select(['v.author_kind', 'o.extract', 'o.title'])
    .where('v.org_id', '=', orgId)
    .where('own.id', '=', payload.draft_version_id)
    .execute();
  return {
    payload,
    connection_id: account?.connection_id ?? seen?.connection_id ?? null,
    membership_id: isGithub ? (account?.owner_id ?? null) : null,
    handle: (isGithub ? account?.github_login : null) ?? account?.handle ?? '',
    pictures: await picturesOf(
      ctx,
      payload.images.map(({ asset_id }) => asset_id),
    ),
    is_assisted: written.some(({ author_kind }) => author_kind !== 'person'),
    answered: written[0]?.extract || written[0]?.title || null,
  };
}

const connected = ({ payload, connection_id }: Post): string => {
  const { network } = payload.venue;
  if (connection_id !== null) return connection_id;
  throw new ConnectorError('not_connected', `The account on ${networkName(network)} is not connected`, {
    provider: network,
  });
};

const outgoing = (
  ctx: JobContext,
  orgId: string,
  post: Post,
  write: (asked: { connection_id: string; method: string; args: unknown }) => Promise<unknown>,
): Outgoing => {
  const { payload, membership_id } = post;
  const connection_id = connected(post);
  const member = membership_id === null ? {} : { membership_id };
  return {
    ...post,
    files: ctx.ports.files,
    async read(method, args) {
      const provider = payload.venue.network as Parameters<
        typeof ctx.ports.connectors.host.read
      >[1]['provider'];
      const asked = { provider, connection_id, method, args, keep_raw: false };
      return (await ctx.ports.connectors.host.read(orgId, asked)).answer;
    },
    write: (method, args) => write({ connection_id, method, args, ...member }),
  };
};

export const postCarrier: Carrier<Post, Placed> = {
  prepare: readPost,
  async send({ ctx, row, write }, post) {
    const { payload, pictures } = post;
    const { network } = payload.venue;
    const isReply = payload.answers_url !== null;
    const how = networks[network];
    const run = isReply ? how?.reply : how?.post;
    if (how === undefined || run === undefined) {
      const what = isReply ? 'answer' : 'post';
      throw cannot(
        network,
        `${networkName(network)} takes no ${what} from an application. Make it by hand and record its address`,
      );
    }
    if (how.takes_pictures !== true && (pictures.length > 0 || payload.images.length > 0)) {
      throw cannot(
        network,
        `The platform puts no picture into a post on ${networkName(network)}. Post it by hand, or take the picture out`,
      );
    }
    if (pictures.length < payload.images.length)
      throw cannot(network, 'A picture of the text is not there any more');
    return run(outgoing(ctx, row.org_id, post, write));
  },
  record: async (ctx, row, placed) => void (await recordPost(ctx, row, placed)),
};

// Only an individually approved, structured insertion from a connected member fork.
// A historic approval for free-form text never authorizes a repository change.
export const pullRequestCarrier: Carrier<Post, Placed> = {
  prepare: readPost,
  async send({ ctx, row, write }, post) {
    const { payload, membership_id } = post;
    const fields = payload.fields;
    const upstream = payload.venue.community;
    if (
      payload.venue.network !== 'github' ||
      !upstream ||
      !membership_id ||
      row.decided_by === null ||
      row.standing_approval_id !== null ||
      !fields ||
      fields.list_action !== 'insert_entry' ||
      typeof fields.fork !== 'string' ||
      !Array.isArray(fields.files) ||
      !payload.text ||
      payload.change_set ||
      payload.images.length
    )
      throw cannot(
        'github',
        'A pull request to a list requires an individually approved file insertion and an installed member fork. Otherwise open it with the approved text and record its address',
      );
    const result = (await outgoing(ctx, row.org_id, post, write).write('open_list_entry', {
      repository: fields.fork,
      upstream,
      base_sha: fields.base_sha,
      branch: `superseo-list-${row.id}`,
      title: payload.title,
      body: payload.text,
      files: fields.files,
    })) as { number: number; url: string };
    return { url: result.url, provider_ref: String(result.number) };
  },
  record: async (ctx, row, placed) => {
    await recordPost(ctx, row, placed);
  },
};

/**
 * Whether a post stands at its network, for an item that a restored database knows nothing of. `cannot_say`: the
 * network does not show it.
 */
export async function findPost(
  ctx: JobContext,
  orgId: string,
  post: Post,
  since: Date,
): Promise<Posted | null | 'cannot_say'> {
  const { payload } = post;
  const shown = networks[payload.venue.network]?.shown;
  const words = folded(wordsOf(payload));
  if (shown === undefined || words === '' || post.connection_id === null) return 'cannot_say';
  const none = () => Promise.reject(new Error('Nothing is written while it is looked up'));
  const posts = await shown(outgoing(ctx, orgId, post, none), since);
  if (posts === null) return 'cannot_say';
  const same = posts.filter((one) => folded(one.words) === words);
  if (same.length === 0) return null;
  // What another item has already is not this one, although it says the same.
  const taken = await ctx.inOrg(orgId, ({ trx }) =>
    trx
      .selectFrom('placements')
      .select('url')
      .where('org_id', '=', orgId)
      .where(
        'url',
        'in',
        same.map(({ url }) => url),
      )
      .execute(),
  );
  const found = same.find(({ url }) => !taken.some((one) => one.url === url));
  if (found === undefined) return null;
  const { words: _, ...placed } = found;
  return placed;
}
