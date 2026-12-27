/**
 * What the platform writes with the App on the organization's own repositories: a pull request on a branch of
 * its own, its closing with a note, a draft of a release, and the labels a person accepted. Chapter 12 section
 * 10. It never writes on the branch of somebody else, publishes no release, and changes no setting.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import {
  appOf,
  get,
  graphql,
  inAddress,
  issueNumber,
  ownerAndName,
  ownRepository,
  problem,
  readList,
  repos,
  repositoryName,
  sameText,
  send,
  signIn,
  userSchema,
} from './client.ts';
import { commentSchema, labelNames } from './fields.ts';
import { entriesQuery } from './queries.ts';
import { defaultBranchOf, headOf, releaseSchema, releasesOf } from './repository.ts';

/** The clocks of two machines differ a little, and GitHub leaves out the parts of a second. */
const slackMs = 120_000;
export const isSince = (created: string, since: Date): boolean =>
  Date.parse(created) >= since.getTime() - slackMs;

// ------------------------------------------------------------------------------------------ a pull request

const path = z
  .string()
  .min(1)
  .max(1000)
  .refine(
    (given) => !given.split('/').some((part) => ['', '.', '..', '.git'].includes(part.toLowerCase())),
    'A path in the repository',
  );
/** The blob that was read before the change, from `repository.file`. Null: the file must not be there yet. */
const was = z
  .string()
  .regex(/^[0-9a-f]{40,64}$/)
  .nullable()
  .optional();
const change = z.union([
  z.strictObject({ path, text: z.string().max(1_000_000), expected_sha: was }),
  z.strictObject({ path, base64: z.base64().max(14_000_000), expected_sha: was }),
  z.strictObject({ path, is_deleted: z.literal(true), expected_sha: was }),
]);
type Change = z.infer<typeof change>;

const branchName = z
  .string()
  .max(200)
  .regex(/^(?![-/.])(?!.*(?:\.\.|\/\/|\/\.|@\{|\.lock(?:\/|$)))[\w./-]*[\w-]$/, 'The name of a branch');
const pullArgs = z.strictObject({
  repository: repositoryName,
  title: z.string().min(1).max(256),
  body: z.string().max(65_000),
  /** Of the platform's own making, and of this one change alone. */
  branch: branchName,
  /** The branch it is for. The default branch when it is left out. */
  base: branchName.optional(),
  commit_message: z.string().min(1).max(5_000),
  files: z
    .array(change)
    .min(1)
    .max(100)
    .refine((files) => new Set(files.map((one) => one.path)).size === files.length, 'A path stands twice'),
});
type PullArgs = z.infer<typeof pullArgs>;

const pullSchema = z.object({
  number: z.int(),
  html_url: z.string(),
  created_at: z.string(),
  head: z.object({ ref: z.string(), sha: z.string() }),
  base: z.object({ ref: z.string() }),
});
const pullAnswer = z.strictObject({
  number: z.int(),
  url: z.string(),
  branch: z.string(),
  base: z.string(),
  head_sha: z.string(),
});
const madePull = (pull: z.infer<typeof pullSchema>) => ({
  number: pull.number,
  url: pull.html_url,
  branch: pull.head.ref,
  base: pull.base.ref,
  head_sha: pull.head.sha,
});

const folderOf = (file: string): string => file.split('/').slice(0, -1).join('/');
interface Entry {
  readonly mode: string;
  readonly oid: string;
}
const foldersData = z.object({
  repository: z.record(
    z.string(),
    z
      .object({
        entries: z.array(z.object({ name: z.string(), mode: z.int(), oid: z.string() })).optional(),
      })
      .nullable(),
  ),
});

/** What stands at the paths now: a script has to stay one that can be run. */
async function entriesAt(
  context: ConnectorContext,
  repository: string,
  commit: string,
  files: readonly Change[],
): Promise<Map<string, Entry>> {
  const folders = [...new Set(files.map((one) => folderOf(one.path)))];
  const { repository: found } = await graphql(context, {
    query: entriesQuery(folders.length),
    variables: {
      ...ownerAndName(repository),
      ...Object.fromEntries(folders.map((folder, index) => [`e${index}`, `${commit}:${folder}`])),
    },
    data: foldersData,
    repeat: 'once',
  });
  const entries = new Map<string, Entry>();
  for (const [index, folder] of folders.entries()) {
    for (const { name, mode, oid } of found[`e${index}`]?.entries ?? []) {
      // GraphQL gives the mode as a number, and the tree wants it in octal.
      entries.set(folder === '' ? name : `${folder}/${name}`, {
        mode: mode.toString(8).padStart(6, '0'),
        oid,
      });
    }
  }
  return entries;
}

const bytesOf = (file: Change): Buffer | null =>
  'text' in file ? Buffer.from(file.text) : 'base64' in file ? Buffer.from(file.base64, 'base64') : null;
/** The id that git gives a file with these bytes. */
const blobId = (bytes: Buffer): string =>
  createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

const mayBeReplaced = new Set(['100644', '100755']);

/** Only what really changes, and nothing when somebody changed a file since it was read. */
function changesOf(files: readonly Change[], entries: Map<string, Entry>): Change[] {
  return files.filter((file) => {
    const now = entries.get(file.path);
    const { expected_sha: before } = file;
    if (before !== undefined && before !== (now?.oid ?? null)) {
      throw problem('invalid', `${file.path} has changed since it was read. Read it again`);
    }
    if (now !== undefined && !mayBeReplaced.has(now.mode)) {
      throw problem('invalid', `${file.path} is no ordinary file`);
    }
    const bytes = bytesOf(file);
    return bytes === null ? now !== undefined : now === undefined || blobId(bytes) !== now.oid;
  });
}

const shaSchema = z.object({ sha: z.string() });
const post = async <Answer>(
  context: ConnectorContext,
  url: string,
  json: unknown,
  answer: z.ZodType<Answer>,
): Promise<Answer> => (await send(context, { method: 'POST', url, json, answer })).body as Answer;

const commitSchema = z.object({ tree: shaSchema });

/**
 * One commit on top of the base, and a branch that ends at it. `there` is where the branch ends that an earlier
 * try left, and null when there is none.
 */
async function commitTo(
  context: ConnectorContext,
  args: PullArgs,
  base: string,
  there: string | null,
): Promise<void> {
  const { repository, branch, commit_message: message, files } = args;
  const git = `${repos(repository)}/git`;
  const parent = await headOf(context, repository, base);
  if (parent === null) throw problem('invalid', `${repository} has no branch ${base}`);
  const { tree: base_tree } = await get(context, `${git}/commits/${parent}`, commitSchema);
  const entries = await entriesAt(context, repository, parent, files);
  const changes = changesOf(files, entries);
  if (changes.length === 0) throw problem('invalid', 'These files are as they should be already');
  const tree: { path: string; mode: string; type: 'blob'; sha?: string | null; content?: string }[] = [];
  for (const file of changes) {
    const at = {
      path: file.path,
      mode: entries.get(file.path)?.mode ?? '100644',
      type: 'blob' as const,
    };
    if ('text' in file) tree.push({ ...at, content: file.text });
    else if ('is_deleted' in file) tree.push({ ...at, sha: null });
    else {
      const blob = { content: file.base64, encoding: 'base64' };
      const { sha } = await post(context, `${git}/blobs`, blob, shaSchema);
      tree.push({ ...at, sha });
    }
  }
  const { sha } = await post(context, `${git}/trees`, { base_tree: base_tree.sha, tree }, shaSchema);
  const commit = await post(context, `${git}/commits`, { message, tree: sha, parents: [parent] }, shaSchema);
  const ref = z.object({ ref: z.string() });
  if (there === null) {
    await post(context, `${git}/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha }, ref);
    return;
  }
  if ((await headOf(context, repository, branch)) !== there) throw taken(repository, branch);
  await send(context, {
    method: 'PATCH',
    url: `${git}/refs/heads/${inAddress(branch)}`,
    json: { sha: commit.sha, force: true },
    answer: ref,
  });
}

const taken = (repository: string, branch: string) =>
  problem('invalid', `${repository} has a branch ${branch} already`);

const pullsFrom = async (context: ConnectorContext, repository: string, branch: string) => {
  const { items } = await readList(context, {
    url: `${repos(repository)}/pulls`,
    query: { head: `${ownerAndName(repository).owner}:${branch}`, state: 'all' },
    answer: z.array(pullSchema),
    items: (found) => found,
  });
  return items.filter(({ head }) => head.ref === branch);
};

/** The App writes under this name. */
const ownName = (context: ConnectorContext): string => `${appOf(context).slug}[bot]`;

const comparedSchema = z.object({
  total_commits: z.int(),
  commits: z.array(z.object({ author: z.object({ login: z.string().optional() }).nullable() })),
});
/**
 * A branch that is there may be what an earlier try left before it came to the pull request. It is that only
 * when nobody but the App has a commit on it and no pull request ever came from it. Any other is not ours.
 */
async function isLeftover(context: ConnectorContext, repository: string, base: string, branch: string) {
  if ((await pullsFrom(context, repository, branch)).length > 0) return false;
  const { total_commits, commits } = await get(
    context,
    `${repos(repository)}/compare/${inAddress(base)}...${inAddress(branch)}`,
    comparedSchema,
  );
  const own = ownName(context);
  return (
    total_commits > 0 &&
    commits.length === total_commits &&
    commits.every(({ author }) => author?.login === own)
  );
}

const isWorkflow = ({ path: file }: Change): boolean => file.toLowerCase().startsWith('.github/workflows/');

const open = write({
  args: pullArgs,
  answer: pullAnswer,
  capability: 'pull_requests.write',
  repeat: 'find',
  async find(context, { repository, branch }, { since }) {
    await signIn(context);
    const pulls = await pullsFrom(context, repository, branch);
    const made = pulls.find(({ created_at }) => isSince(created_at, since));
    return made === undefined ? null : madePull(made);
  },
  async run(context, args) {
    const { repository, title, body, branch } = args;
    const permissions = args.files.some(isWorkflow) ? ['workflows'] : [];
    ownRepository(context, repository, 'contents', 'pull_requests', ...permissions);
    await signIn(context, 'once');
    const base = args.base ?? (await defaultBranchOf(context, repository));
    if (base === branch) throw problem('invalid', 'A pull request needs a branch of its own');
    const there = await headOf(context, repository, branch);
    if (there !== null && !(await isLeftover(context, repository, base, branch))) {
      throw taken(repository, branch);
    }
    // The files may have been corrected since an earlier try, so its commit is never taken as it is.
    await commitTo(context, args, base, there);
    return madePull(
      await post(context, `${repos(repository)}/pulls`, { title, body, head: branch, base }, pullSchema),
    );
  },
});

const closeArgs = z.strictObject({
  repository: repositoryName,
  number: issueNumber,
  /** Why it is closed. It is written once, before the pull request is closed. */
  comment: z.string().min(1).max(65_000).optional(),
});
const closeSchema = z.object({
  number: z.int(),
  html_url: z.string(),
  state: z.enum(['open', 'closed']),
  merged_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  created_at: z.string(),
  user: userSchema,
});
const closed = (pull: z.infer<typeof closeSchema>) => ({
  number: pull.number,
  url: pull.html_url,
  closed_at: pull.closed_at,
});

/** Chapter 19 section 7: the platform closes its own pull request that nobody took up, and says so on it. */
const close = write({
  args: closeArgs,
  answer: z.strictObject({ number: z.int(), url: z.string(), closed_at: z.string().nullable() }),
  capability: 'pull_requests.write',
  repeat: 'find',
  async find(context, { repository, number }) {
    await signIn(context);
    const pull = await get(context, `${repos(repository)}/pulls/${number}`, closeSchema);
    return pull.state === 'closed' ? closed(pull) : null;
  },
  async run(context, { repository, number, comment }) {
    ownRepository(context, repository, 'pull_requests');
    await signIn(context, 'once');
    const at = `${repos(repository)}/pulls/${number}`;
    const pull = await get(context, at, closeSchema);
    if (pull.merged_at !== null) throw problem('invalid', 'This pull request is merged already');
    if (pull.state === 'closed') return closed(pull);
    const own = ownName(context);
    if (pull.user?.login !== own) {
      throw problem('invalid', 'The platform closes only a pull request that it opened');
    }
    if (comment !== undefined) {
      const url = `${repos(repository)}/issues/${number}/comments`;
      const { items } = await readList(context, {
        url,
        answer: z.array(commentSchema),
        items: (found) => found,
      });
      if (!items.some(({ user, body }) => user?.login === own && sameText(body ?? '', comment))) {
        await post(context, url, { body: comment }, commentSchema);
      }
    }
    const { body } = await send(context, {
      method: 'PATCH',
      url: at,
      json: { state: 'closed' },
      answer: closeSchema,
    });
    return closed(body);
  },
});

// ------------------------------------------------------------------------------------- a draft of a release

const draftArgs = z.strictObject({
  repository: repositoryName,
  tag: z.string().min(1).max(250),
  name: z.string().min(1).max(250),
  body: z.string().max(125_000),
  /** The branch or the commit that the tag is made at when a person publishes. */
  target: z.string().min(1).max(250).optional(),
  /**
   * What the platform saved for this tag before, and now writes over. A draft that is there has to be the
   * App's and to say still just that, because the maintainer edits it at GitHub.
   */
  replaces: z.strictObject({ name: z.string(), body: z.string() }).optional(),
});
type DraftArgs = z.infer<typeof draftArgs>;
const madeDraft = ({ id, html_url, tag_name }: z.infer<typeof releaseSchema>) => ({
  id,
  url: html_url,
  tag: tag_name,
});

/** A draft has no address of its own by its tag, so it is looked for in the list. */
async function releasesWith(context: ConnectorContext, { repository, tag }: DraftArgs) {
  const { items } = await releasesOf(context, repository);
  return items.filter(({ tag_name }) => tag_name === tag);
}

/** A person publishes it. What they published is never changed. Chapter 12 section 5.3. */
const saveDraft = write({
  args: draftArgs,
  answer: z.strictObject({ id: z.int(), url: z.string(), tag: z.string() }),
  capability: 'releases.write',
  repeat: 'find',
  async find(context, args) {
    await signIn(context);
    const own = ownName(context);
    const made = (await releasesWith(context, args)).find(
      ({ draft, author, name, body }) =>
        draft && author?.login === own && sameText(name, args.name) && sameText(body ?? '', args.body),
    );
    return made === undefined ? null : madeDraft(made);
  },
  async run(context, args) {
    const { repository, tag, name, body, target } = args;
    ownRepository(context, repository, 'contents');
    await signIn(context, 'once');
    const there = await releasesWith(context, args);
    if (there.some(({ draft }) => !draft)) {
      throw problem('invalid', `The release ${tag} is published already, and is changed at GitHub`);
    }
    const own = ownName(context);
    if (there.some(({ author }) => author?.login !== own)) {
      throw problem('invalid', `The maintainer has a draft for ${tag} at GitHub, and it is left alone`);
    }
    const [held] = there;
    const says = (saved: { name: string; body: string } | undefined) =>
      saved !== undefined &&
      held !== undefined &&
      sameText(held.name, saved.name) &&
      sameText(held.body ?? '', saved.body);
    if (held !== undefined && !says(args) && !says(args.replaces)) {
      throw problem(
        'invalid',
        `The draft for ${tag} at GitHub is not what the platform saved there last, so it is left as it is`,
      );
    }
    const url = `${repos(repository)}/releases`;
    const sent = await send(context, {
      ...(held === undefined ? { method: 'POST', url } : { method: 'PATCH', url: `${url}/${held.id}` }),
      json: {
        tag_name: tag,
        name,
        body,
        draft: true,
        ...(target === undefined ? {} : { target_commitish: target }),
      },
      answer: releaseSchema,
    });
    return madeDraft(sent.body);
  },
});

// -------------------------------------------------------------------------------------------------- labels

const label = z.string().min(1).max(50);
const setLabels = write({
  args: z
    .strictObject({
      repository: repositoryName,
      number: issueNumber,
      add: z.array(label).max(20).default([]),
      remove: z.array(label).max(20).default([]),
    })
    .refine(({ add, remove }) => add.length + remove.length > 0, 'No label is named'),
  answer: z.strictObject({ labels: z.array(z.string()) }),
  capability: 'labels.write',
  repeat: 'safe',
  async run(context, { repository, number, add, remove }) {
    ownRepository(context, repository, 'issues');
    await signIn(context);
    const url = `${repos(repository)}/issues/${number}/labels`;
    const known = await getLabels(context, `${repos(repository)}/labels`);
    const unknown = add.filter((name) => !known.some((one) => one.toLowerCase() === name.toLowerCase()));
    // GitHub would make a label that nobody has, and what labels there are is the maintainer's to say.
    if (unknown.length > 0) throw problem('invalid', `${repository} has no label ${unknown.join(', ')}`);
    for (const name of remove) {
      await send(context, {
        method: 'DELETE',
        url: `${url}/${encodeURIComponent(name)}`,
        repeat: 'safe',
        also_ok: [404],
        answer: 'nothing',
      });
    }
    if (add.length > 0) {
      await send(context, {
        method: 'POST',
        url,
        json: { labels: add },
        repeat: 'safe',
        answer: 'nothing',
      });
    }
    return { labels: await getLabels(context, url) };
  },
});
const getLabels = async (context: ConnectorContext, url: string): Promise<string[]> => {
  const { items } = await readList(context, {
    url,
    answer: z.array(z.object({ name: z.string() })),
    items: (found) => labelNames(found),
  });
  return items;
};

export const ownWrites = {
  'pull_request.open': open,
  'pull_request.close': close,
  'release.save_draft': saveDraft,
  'issue.set_labels': setLabels,
};
