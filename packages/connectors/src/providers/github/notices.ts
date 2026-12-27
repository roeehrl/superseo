/**
 * What GitHub sends to the App's address for notices: an installation that changed, a star, a release, an issue,
 * a comment, a pull request, a discussion, a run that ended. Chapter 12 sections 4.1 and 4.2.
 * https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
 *
 *   const read = readNotice({ headers, body, app });
 *
 * GitHub waits 10 seconds for an answer and sends nothing again by itself, so a notice is queued at once, and
 * the daily reading fills in what was lost. `delivery_id` is the key against handling one twice.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Credential } from '../../core/adapter.ts';
import { userSchema, writer } from './client.ts';
import {
  type Comment,
  commentOf,
  commentSchema,
  issueSchema,
  labelNames,
  type Thread,
  threadOf,
} from './fields.ts';

/** Whether these very bytes were signed with the App's secret for notices. */
export function isSigned(body: Uint8Array, signature: string | null, secret: string): boolean {
  if (signature === null || secret === '') return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

type Note =
  /** The connection with this `external_id` is lost, or works again, or has other permissions. */
  | {
      readonly kind: 'installation';
      readonly change: 'created' | 'removed' | 'suspended' | 'resumed' | 'permissions_changed';
      readonly scopes: string[];
    }
  | {
      readonly kind: 'installation_repositories';
      readonly added: string[];
      readonly removed: string[];
    }
  /** `repository` is its name now, and `before` the one it had. */
  | {
      readonly kind: 'repository';
      readonly change:
        | 'renamed'
        | 'transferred'
        | 'deleted'
        | 'archived'
        | 'unarchived'
        | 'edited'
        | 'publicized'
        | 'privatized';
      readonly before: string | null;
    }
  /** Who gave it is not told: chapter 12 section 10. */
  | {
      readonly kind: 'star';
      readonly change: 'given' | 'taken_back';
      readonly stars: number;
      readonly at: string | null;
    }
  | {
      readonly kind: 'release';
      readonly change: string;
      readonly id: number;
      readonly tag: string;
      readonly url: string;
      readonly is_draft: boolean;
      readonly is_prerelease: boolean;
      readonly published_at: string | null;
    }
  | { readonly kind: 'thread'; readonly change: string; readonly thread: Thread }
  | {
      readonly kind: 'comment';
      readonly change: string;
      readonly on: 'issue' | 'pull_request' | 'discussion';
      readonly number: number;
      readonly comment: Comment;
      /**
       * Of a reply below a comment of a discussion: the number of that comment, as its address ends. A notice
       * has not its id, so `comment.reply_to` is null then too, and `discussion.get` has it.
       * `discussion.reply` takes `comment.id` all the same, and answers below the comment above.
       */
      readonly parent_id: string | null;
    }
  | {
      readonly kind: 'workflow_run';
      readonly change: string;
      readonly run_id: number;
      /** The path of the workflow's file. */
      readonly workflow: string;
      readonly status: string | null;
      readonly conclusion: string | null;
      readonly branch: string | null;
      readonly head_sha: string;
      readonly url: string;
    }
  /** Commits that arrived on a branch: files that were read may have changed. */
  | { readonly kind: 'push'; readonly branch: string; readonly head_sha: string }
  /** A member took back their authorization: their credential in the slot `member` is no good. */
  | { readonly kind: 'authorization_revoked'; readonly login: string }
  /** GitHub tries the address. */
  | { readonly kind: 'ping' }
  /** Nothing that the platform acts on. */
  | { readonly kind: 'other' };

export type GitHubNotice = Note & {
  readonly delivery_id: string;
  readonly event: string;
  /** `external_id` of the connection. Null for a notice that belongs to no installation. */
  readonly installation_id: string | null;
  /** `owner/name`, where the notice is about one repository. */
  readonly repository: string | null;
};

export type ReadNotice =
  | { readonly ok: true; readonly notice: GitHubNotice }
  /** `unsigned` is answered with 401. `unreadable` is signed and has another form than GitHub documents. */
  | { readonly ok: false; readonly reason: 'unsigned' | 'unreadable'; readonly message: string };

const envelope = z.object({
  action: z.string().optional(),
  installation: z.object({ id: z.int() }).optional(),
  repository: z.object({ full_name: z.string() }).optional(),
});
const action = z.string();
const named = z.array(z.object({ full_name: z.string() }));

const installationChanges = {
  created: 'created',
  deleted: 'removed',
  suspend: 'suspended',
  unsuspend: 'resumed',
  new_permissions_accepted: 'permissions_changed',
} as const;

const issueIn = issueSchema;
const pullIn = issueSchema.omit({ repository_url: true, pull_request: true }).extend({
  merged_at: z.string().nullish(),
});
/** A discussion as a notice has it, which is not as GraphQL has it. */
const discussionIn = z.object({
  number: z.int(),
  html_url: z.string(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.string(),
  state_reason: z.string().nullish(),
  locked: z.boolean(),
  answer_html_url: z.string().nullish(),
  user: userSchema,
  author_association: z.string(),
  category: z.object({ name: z.string(), is_answerable: z.boolean() }),
  labels: z.array(z.object({ name: z.string() })).optional(),
  comments: z.int(),
  created_at: z.string(),
  updated_at: z.string(),
});
const discussionCommentIn = commentSchema.omit({ id: true, in_reply_to_id: true }).extend({
  node_id: z.string(),
  parent_id: z.int().nullable(),
});

const discussionThread = (found: z.infer<typeof discussionIn>, repository: string): Thread => ({
  kind: 'discussion',
  repository,
  number: found.number,
  url: found.html_url,
  title: found.title,
  body: found.body ?? '',
  state: found.state === 'closed' ? 'closed' : 'open',
  state_reason: found.state_reason ?? null,
  is_locked: found.locked,
  is_draft: false,
  is_answered: found.category.is_answerable ? found.answer_html_url != null : null,
  category: found.category.name,
  labels: labelNames(found.labels ?? []),
  comments: found.comments,
  created_at: found.created_at,
  updated_at: found.updated_at,
  closed_at: null,
  merged_at: null,
  ...writer(found.user, found.author_association),
});

/** One reader for each event that the App subscribes to. The others are `other`. */
const readers: Readonly<Record<string, (body: unknown, repository: string) => Note>> = {
  ping: () => ({ kind: 'ping' }),
  installation(body) {
    const found = z
      .object({ action, installation: z.object({ permissions: z.record(z.string(), z.string()) }) })
      .parse(body);
    if (!Object.hasOwn(installationChanges, found.action)) return { kind: 'other' };
    return {
      kind: 'installation',
      change: installationChanges[found.action as keyof typeof installationChanges],
      scopes: Object.entries(found.installation.permissions)
        .map(([name, level]) => `${name}:${level}`)
        .sort(),
    };
  },
  installation_repositories(body) {
    const found = z.object({ repositories_added: named, repositories_removed: named }).parse(body);
    const names = (list: z.infer<typeof named>) => list.map(({ full_name }) => full_name);
    return {
      kind: 'installation_repositories',
      added: names(found.repositories_added),
      removed: names(found.repositories_removed),
    };
  },
  repository(body, repository) {
    const { action: change } = z.object({ action }).parse(body);
    const [owner = '', name = ''] = repository.split('/');
    switch (change) {
      case 'renamed': {
        const { changes } = z
          .object({ changes: z.object({ repository: z.object({ name: z.object({ from: z.string() }) }) }) })
          .parse(body);
        return { kind: 'repository', change, before: `${owner}/${changes.repository.name.from}` };
      }
      case 'transferred': {
        const account = z.object({ login: z.string() }).nullish();
        const { changes } = z
          .object({
            changes: z.object({
              owner: z.object({ from: z.object({ user: account, organization: account }) }),
            }),
          })
          .parse(body);
        const from = changes.owner.from.user ?? changes.owner.from.organization;
        return { kind: 'repository', change, before: from == null ? null : `${from.login}/${name}` };
      }
      case 'deleted':
      case 'archived':
      case 'unarchived':
      case 'edited':
      case 'publicized':
      case 'privatized':
        return { kind: 'repository', change, before: null };
      default:
        return { kind: 'other' };
    }
  },
  star(body) {
    const found = z
      .object({
        action,
        starred_at: z.string().nullish(),
        repository: z.object({ stargazers_count: z.int() }),
      })
      .parse(body);
    return {
      kind: 'star',
      change: found.action === 'created' ? 'given' : 'taken_back',
      stars: found.repository.stargazers_count,
      at: found.starred_at ?? null,
    };
  },
  release(body) {
    const { action: change, release } = z
      .object({
        action,
        release: z.object({
          id: z.int(),
          tag_name: z.string(),
          html_url: z.string(),
          draft: z.boolean(),
          prerelease: z.boolean(),
          published_at: z.string().nullable(),
        }),
      })
      .parse(body);
    return {
      kind: 'release',
      change,
      id: release.id,
      tag: release.tag_name,
      url: release.html_url,
      is_draft: release.draft,
      is_prerelease: release.prerelease,
      published_at: release.published_at,
    };
  },
  issues(body) {
    const found = z.object({ action, issue: issueIn }).parse(body);
    return { kind: 'thread', change: found.action, thread: threadOf(found.issue) };
  },
  pull_request(body, repository) {
    const { action: change, pull_request: pull } = z.object({ action, pull_request: pullIn }).parse(body);
    const thread = threadOf({
      ...pull,
      repository_url: repository,
      pull_request: { merged_at: pull.merged_at },
    });
    return { kind: 'thread', change, thread };
  },
  discussion(body, repository) {
    const found = z.object({ action, discussion: discussionIn }).parse(body);
    return { kind: 'thread', change: found.action, thread: discussionThread(found.discussion, repository) };
  },
  issue_comment(body) {
    const found = z
      .object({
        action,
        issue: z.object({ number: z.int(), pull_request: z.object({}).optional() }),
        comment: commentSchema,
      })
      .parse(body);
    return {
      kind: 'comment',
      change: found.action,
      on: found.issue.pull_request === undefined ? 'issue' : 'pull_request',
      number: found.issue.number,
      comment: commentOf(found.comment),
      parent_id: null,
    };
  },
  discussion_comment(body) {
    const {
      action: change,
      discussion,
      comment,
    } = z
      .object({ action, discussion: z.object({ number: z.int() }), comment: discussionCommentIn })
      .parse(body);
    return {
      kind: 'comment',
      change,
      on: 'discussion',
      number: discussion.number,
      // GraphQL knows a comment by this id, and it is the only way to discussions.
      comment: { ...commentOf({ ...comment, id: 0 }), id: comment.node_id },
      parent_id: comment.parent_id === null ? null : String(comment.parent_id),
    };
  },
  workflow_run(body) {
    const { action: change, workflow_run: run } = z
      .object({
        action,
        workflow_run: z.object({
          id: z.int(),
          path: z.string(),
          status: z.string().nullable(),
          conclusion: z.string().nullable(),
          head_branch: z.string().nullable(),
          head_sha: z.string(),
          html_url: z.string(),
        }),
      })
      .parse(body);
    return {
      kind: 'workflow_run',
      change,
      run_id: run.id,
      workflow: run.path,
      status: run.status,
      conclusion: run.conclusion,
      branch: run.head_branch,
      head_sha: run.head_sha,
      url: run.html_url,
    };
  },
  push(body) {
    const found = z.object({ ref: z.string(), after: z.string(), deleted: z.boolean() }).parse(body);
    const [, branch] = /^refs\/heads\/(.+)$/.exec(found.ref) ?? [];
    return branch === undefined || found.deleted
      ? { kind: 'other' }
      : { kind: 'push', branch, head_sha: found.after };
  },
  github_app_authorization(body) {
    const { sender } = z.object({ sender: z.object({ login: z.string() }) }).parse(body);
    return { kind: 'authorization_revoked', login: sender.login };
  },
};

/** The events that the App's registration has to subscribe to. The rest of `readers` comes without asking. */
export const subscribedEvents = [
  'discussion',
  'discussion_comment',
  'issue_comment',
  'issues',
  'pull_request',
  'push',
  'release',
  'repository',
  'star',
  'workflow_run',
] as const;

/**
 * Checks the signature over the bytes as they came, and then reads them. `app` is what `provider_apps` holds
 * for GitHub, with `webhook_secret` in it.
 */
export function readNotice(given: {
  readonly headers: Pick<Headers, 'get'>;
  readonly body: Uint8Array;
  readonly app: Credential;
}): ReadNotice {
  const { headers, body, app } = given;
  const secret = typeof app.webhook_secret === 'string' ? app.webhook_secret : '';
  const no = (reason: 'unsigned' | 'unreadable', message: string) =>
    ({ ok: false, reason, message }) as const;
  if (!isSigned(body, headers.get('x-hub-signature-256'), secret)) {
    return no('unsigned', 'The notice is not signed by GitHub');
  }
  const event = headers.get('x-github-event');
  const delivery_id = headers.get('x-github-delivery');
  if (event === null || delivery_id === null) return no('unreadable', 'The notice does not say what it is');
  try {
    const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    const { installation, repository } = envelope.parse(json);
    const name = repository?.full_name ?? '';
    const note = Object.hasOwn(readers, event) ? readers[event]?.(json, name) : undefined;
    return {
      ok: true,
      notice: {
        delivery_id,
        event,
        installation_id: installation === undefined ? null : String(installation.id),
        repository: repository?.full_name ?? null,
        ...(note ?? { kind: 'other' as const }),
      },
    };
  } catch (error) {
    // Only the names of fields: what the notice says stays out of a log.
    const places =
      error instanceof z.ZodError
        ? error.issues.slice(0, 3).map(({ path, code }) => `${path.join('.')} (${code})`)
        : ['it is no JSON'];
    return no('unreadable', `The notice ${event} is not as expected: ${places.join(', ')}`);
  }
}
