/**
 * The names that some callers still use for operations that were renamed when all adapters got one way to name
 * their operations and to read a list in pages (`cursor` and `next_cursor`). The callers are in the packages of the
 * worker and the API, and move at their own time. A former name is in no list of an adapter: it is found by who asks
 * for it and by nobody who looks. When no caller has one any more, this file goes, with its line in `adapter.ts`.
 */
import { z } from 'zod';
import type { Connector, ReadOperation, WriteOperation } from './adapter.ts';

/** What the place in a list was called: in the arguments. In the answer it was always `next`. */
type Place = 'page' | 'next';

interface Former {
  readonly reads?: Readonly<Record<string, string>>;
  readonly writes?: Readonly<Record<string, string>>;
  /** The argument for the place in a list, of the reads in `lists` and of every former name. */
  readonly place?: Place;
  /** Reads that kept their name, and whose list was asked for in the former way. */
  readonly lists?: readonly string[];
}

const network: Former = {
  reads: { search: 'search_posts', read_post: 'post', replies: 'thread' },
  writes: { post: 'send_post', reply: 'send_reply' },
  place: 'next',
  lists: ['account_posts', 'mentions'],
};

const former: Readonly<Record<string, Former>> = {
  x: network,
  threads: network,
  linkedin: { writes: { post: 'send_post', reply: 'send_reply' } },
  gmail: { place: 'page', lists: ['received'] },
  nimerpay: {
    reads: {
      'subscription.get': 'subscription',
      'invoice.list': 'invoices',
      'portal.open': 'portal_session',
    },
    writes: { 'subscription.change': 'change_subscription', 'subscription.end': 'end_subscription' },
  },
  github: {
    reads: {
      'repository.get': 'repository',
      'repository.tree': 'repository_tree',
      'repository.file': 'repository_file',
      'repository.readme': 'repository_readme',
      'repository.community_profile': 'repository_community_profile',
      'repository.traffic': 'repository_traffic',
      'repository.star_history': 'repository_star_history',
      'repository.releases': 'repository_releases',
      'repository.release': 'repository_release',
      'repository.issues': 'repository_issues',
      'repository.comments': 'repository_comments',
      'repository.discussions': 'repository_discussions',
      'issue.get': 'issue',
      'discussion.get': 'discussion',
      'pull_request.get': 'pull_request',
      'pull_requests.by_author': 'pull_requests_by_author',
      'pull_requests.merged': 'pull_requests_merged',
      'search.issues': 'search_issues',
      'search.discussions': 'search_discussions',
      'post.get': 'post',
      'account.activity': 'account_activity',
      'workflow.runs': 'workflow_runs',
      'workflow.jobs': 'workflow_jobs',
      'workflow.log': 'workflow_log',
    },
    writes: {
      'pull_request.open': 'open_pull_request',
      'pull_request.close': 'close_pull_request',
      'release.save_draft': 'save_release_draft',
      'issue.set_labels': 'set_issue_labels',
      'issue.reply': 'reply_to_issue',
      'issue.open': 'open_issue',
      'discussion.reply': 'reply_to_discussion',
      'discussion.open': 'open_discussion',
    },
    place: 'page',
  },
};

/** Every former name of a provider's operations, with its present one. */
export const formerNamesOf = (
  provider: string,
): {
  readonly reads: Readonly<Record<string, string>>;
  readonly writes: Readonly<Record<string, string>>;
} => {
  const { reads = {}, writes = {} } = former[provider] ?? {};
  return { reads, writes };
};

/** What an operation is called now. Whatever looks at the name of an operation looks at this one. */
export function presentName(connector: Connector, kind: 'reads' | 'writes', method: string): string {
  if (Object.keys(connector[kind]).includes(method)) return method;
  const names = formerNamesOf(connector.provider)[kind];
  return Object.hasOwn(names, method) ? (names[method] ?? method) : method;
}

const hasPlace = (place: Place, args: unknown): args is Record<string, unknown> =>
  typeof args === 'object' && args !== null && Object.hasOwn(args, place) && !Object.hasOwn(args, 'cursor');

/** Takes the place under its former name too, and answers the next one under both, the former one unlisted. */
const asBefore = (operation: ReadOperation, place: Place): ReadOperation => ({
  ...operation,
  args: z.preprocess((args) => {
    if (!hasPlace(place, args)) return args;
    const { [place]: cursor, ...more } = args;
    return { ...more, cursor };
  }, operation.args),
  async run(context, args) {
    const answer = await operation.run(context, args);
    if (typeof answer === 'object' && answer !== null && 'next_cursor' in answer) {
      Object.defineProperty(answer, 'next', { value: answer.next_cursor });
    }
    return answer;
  },
});

function put<Operation>(all: Readonly<Record<string, Operation>>, name: string, one: Operation | undefined) {
  if (one !== undefined && !Object.hasOwn(all, name)) Object.defineProperty(all, name, { value: one });
}

/** Adds them to an adapter, where nobody who lists its operations sees them. */
export function withFormerNames<Made extends Connector>(connector: Made): Made {
  const { reads: ofReads = {}, writes: ofWrites = {}, place, lists = [] } = former[connector.provider] ?? {};
  const reads: Record<string, ReadOperation> = { ...connector.reads };
  const writes: Record<string, WriteOperation> = { ...connector.writes };
  const before = (one: ReadOperation | undefined) =>
    one === undefined || place === undefined ? one : asBefore(one, place);
  for (const name of lists) {
    const one = before(reads[name]);
    if (one !== undefined) reads[name] = one;
  }
  for (const [name, now] of Object.entries(ofReads)) put(reads, name, before(connector.reads[now]));
  for (const [name, now] of Object.entries(ofWrites)) put(writes, name, connector.writes[now]);
  return { ...connector, reads, writes };
}
