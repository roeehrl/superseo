/**
 * Reviewed entries in public lists. Use a member's already installed fork and an immutable
 * upstream commit. Never create a fork, force a ref, change the default branch or merge.
 */
import { z } from 'zod';
import { write } from '../../core/adapter.ts';
import { asMember, get, ownRepository, problem, repos, repositoryName, send } from './client.ts';

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const oid = z.object({ sha });
const pr = z.object({
  number: z.int().positive(),
  html_url: z.string().url(),
  title: z.string(),
  body: z.string().nullable(),
  head: z.object({ ref: z.string() }),
});
const file = z.strictObject({
  path: z.enum(['README.md', 'README-zh.md', 'README-ja.md', 'README-ko.md', 'applications.json']),
  before_sha: sha,
  before_line: z.string().min(1).max(2000),
  insertion: z.string().min(1).max(10000),
});
const input = z.strictObject({
  repository: repositoryName,
  upstream: repositoryName,
  base_sha: sha,
  branch: z.string().regex(/^superseo-list-[a-z0-9-]{1,80}$/),
  title: z.string().min(1).max(256),
  body: z.string().min(1).max(65000),
  files: z.array(file).min(1).max(4),
});
const targets = new Map([
  ['serhii-londar/open-source-mac-os-apps', ['applications.json']],
  ['jaywcjlove/awesome-mac', ['README.md', 'README-zh.md', 'README-ja.md', 'README-ko.md']],
  ['ichait/awesome-macos', ['README.md']],
]);
const fork = z.object({
  full_name: z.string(),
  private: z.boolean(),
  parent: z.object({ full_name: z.string() }),
});
const checked = (name: string, files: readonly z.infer<typeof file>[]) => {
  const allowed = targets.get(name.toLowerCase());
  if (!allowed || allowed.length !== files.length || !allowed.every((p) => files.some((f) => f.path === p)))
    throw problem('invalid', 'The approved change must cover exactly the entry files for this list.');
};
const answer = z.object({ number: z.int(), url: z.string() });

export function insertEntry(before: string, change: z.infer<typeof file>) {
  const lines = before.split('\n');
  const at = lines.indexOf(change.before_line);
  if (at < 0 || at !== lines.lastIndexOf(change.before_line))
    throw problem('invalid', 'The approved insertion point is missing or ambiguous.');
  if (change.path === 'applications.json') {
    const parsed = z
      .object({ applications: z.array(z.object({ repo_url: z.string().optional() })) })
      .safeParse(JSON.parse(before));
    const next = z
      .object({ applications: z.array(z.object({ repo_url: z.string().optional() })) })
      .safeParse(JSON.parse([...lines.slice(0, at), change.insertion, ...lines.slice(at)].join('\n')));
    if (
      !parsed.success ||
      !next.success ||
      next.data.applications.length !== parsed.data.applications.length + 1
    )
      throw problem('invalid', 'The change must add one valid application.');
  } else if (!/^- [^\r\n]+$/.test(change.insertion))
    throw problem('invalid', 'Expected one reviewed list entry.');
  lines.splice(at, 0, change.insertion);
  return lines.join('\n');
}

export const listPull = write({
  args: input,
  answer,
  slot: 'member',
  capability: 'pull_requests.write',
  repeat: 'find',
  async find(ctx, args) {
    checked(args.upstream, args.files);
    const { login, headers: as } = asMember(ctx);
    const rows = await get(ctx, `${repos(args.upstream)}/pulls`, z.array(pr), {
      as,
      query: { state: 'all', head: `${login}:${args.branch}` },
    });
    const found = rows.find(
      (p) => p.head.ref === args.branch && p.title === args.title && p.body === args.body,
    );
    return found ? { number: found.number, url: found.html_url } : null;
  },
  async run(ctx, args) {
    checked(args.upstream, args.files);
    const { login, headers: as } = asMember(ctx);
    const { repository, upstream, base_sha, branch } = args;
    ownRepository(ctx, repository, 'contents', 'pull_requests');
    const dest = repos(repository),
      source = repos(upstream);
    const own = await get(ctx, dest, fork, { as, is_unkept: true });
    if (
      own.private ||
      own.full_name !== repository ||
      !repository.toLowerCase().startsWith(`${login.toLowerCase()}/`) ||
      own.parent.full_name.toLowerCase() !== upstream.toLowerCase()
    )
      throw problem('invalid', 'Select the signed-in member’s installed public fork of this list.');
    const main = await get(ctx, source, z.object({ default_branch: z.string() }), { as, is_unkept: true });
    const head = await get(
      ctx,
      `${source}/commits/${encodeURIComponent(main.default_branch)}`,
      z.object({ sha, commit: z.object({ tree: oid }) }),
      { as },
    );
    if (head.sha !== base_sha)
      throw problem('invalid', 'The list changed. Review an updated entry before submitting.');
    const entries = await get(
      ctx,
      `${source}/git/trees/${head.commit.tree.sha}`,
      z.object({
        truncated: z.literal(false),
        tree: z.array(z.object({ path: z.string(), mode: z.string(), sha })),
      }),
      { as },
    );
    const tree = [];
    for (const f of args.files) {
      if (!entries.tree.some((e) => e.path === f.path && e.mode === '100644' && e.sha === f.before_sha))
        throw problem('invalid', 'The list file changed.');
      const blob = await get(
        ctx,
        `${source}/git/blobs/${f.before_sha}`,
        z.object({ encoding: z.literal('base64'), content: z.string().max(12000000) }),
        { as },
      );
      const content = insertEntry(
        new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(blob.content, 'base64')),
        f,
      );
      tree.push({ path: f.path, mode: '100644', type: 'blob', content });
    }
    const made = await send(ctx, {
      method: 'POST',
      url: `${dest}/git/trees`,
      as,
      json: { base_tree: head.commit.tree.sha, tree },
      answer: oid,
    });
    const commit = await send(ctx, {
      method: 'POST',
      url: `${dest}/git/commits`,
      as,
      json: { message: args.title, tree: made.body.sha, parents: [base_sha] },
      answer: oid,
    });
    await send(ctx, {
      method: 'POST',
      url: `${dest}/git/refs`,
      as,
      json: { ref: `refs/heads/${branch}`, sha: commit.body.sha },
      answer: z.object({ ref: z.string() }),
    });
    const result = await send(ctx, {
      method: 'POST',
      url: `${source}/pulls`,
      as,
      json: { head: `${login}:${branch}`, base: main.default_branch, title: args.title, body: args.body },
      answer: pr,
    });
    return { number: result.body.number, url: result.body.html_url };
  },
});
