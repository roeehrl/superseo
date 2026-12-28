/**
 * What the collectors, the checks of chapter 12 section 5 and the reading of sources take from a repository:
 * its facts, its files, its community files, its traffic, its stars and its releases.
 */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import {
  addressCursor,
  bearer,
  get,
  graphql,
  inAddress,
  onRepository,
  orNull,
  ownerAndName,
  problem,
  readList,
  repos,
  repositoryName,
  signIn,
  userSchema,
} from './client.ts';
import { repositoriesOf } from './connect.ts';
import { communityQuery, countsQuery, repositoriesQuery } from './queries.ts';

const ofRepository = z.strictObject({ repository: repositoryName });
/** A branch, a tag or a commit. The newest state of the default branch when it is left out. */
const reference = z.string().min(1).max(250).optional();

const listedSchema = z.object({
  nameWithOwner: z.string(),
  url: z.string(),
  description: z.string().nullable(),
  isPrivate: z.boolean(),
  isArchived: z.boolean(),
  isFork: z.boolean(),
  stargazerCount: z.int(),
});
const repositories = read({
  args: z.strictObject({ cursor: addressCursor }),
  capability: 'repositories.read',
  async run(context, { cursor }) {
    const { items, next } = await repositoriesOf(context, await signIn(context), cursor);
    const found: z.infer<typeof listedSchema>[] = [];
    // Which ones there are is told by REST alone, in an answer that is not kept. What is said of them is.
    for (let from = 0; from < items.length; from += 100) {
      const { nodes } = await graphql(context, {
        query: repositoriesQuery,
        variables: { ids: items.slice(from, from + 100).map(({ node_id }) => node_id) },
        data: z.object({ nodes: z.array(listedSchema) }),
      });
      found.push(...nodes);
    }
    return {
      repositories: found.map((one) => ({
        repository: one.nameWithOwner,
        url: one.url,
        description: one.description,
        is_private: one.isPrivate,
        is_archived: one.isArchived,
        is_fork: one.isFork,
        stars: one.stargazerCount,
      })),
      next_cursor: next,
    };
  },
});

// ------------------------------------------------------------------------------------------------ its facts

const repositorySchema = z.object({
  full_name: z.string(),
  html_url: z.string(),
  description: z.string().nullable(),
  homepage: z.string().nullish(),
  topics: z.array(z.string()).optional(),
  license: z.object({ key: z.string(), spdx_id: z.string().nullable() }).nullish(),
  language: z.string().nullish(),
  default_branch: z.string(),
  private: z.boolean(),
  fork: z.boolean(),
  archived: z.boolean(),
  has_issues: z.boolean(),
  has_discussions: z.boolean().optional(),
  open_issues_count: z.int(),
  created_at: z.string(),
  pushed_at: z.string().nullish(),
});

/** GitHub may give a `temp_clone_token` with a repository, so this answer is not kept. */
const repositoryAt = async <Answer>(
  context: ConnectorContext,
  repository: string,
  answer: z.ZodType<Answer>,
) => orNull(get(context, repos(repository), answer, { as: bearer(await signIn(context)), is_unkept: true }));

const facts = onRepository('repositories.read', ofRepository, async (context, { repository }) => {
  const found = await repositoryAt(context, repository, repositorySchema);
  if (found === null) return null;
  // What is counted day by day is taken from an answer that is kept, so that it can be traced.
  const { repository: counts } = await graphql(context, {
    query: countsQuery,
    // The name as it is now: the answer above followed a repository that was renamed.
    variables: ownerAndName(found.full_name),
    data: z.object({
      repository: z.object({
        stargazerCount: z.int(),
        forkCount: z.int(),
        watchers: z.object({ totalCount: z.int() }),
        usesCustomOpenGraphImage: z.boolean(),
        openGraphImageUrl: z.string(),
      }),
    }),
  });
  return {
    repository: found.full_name,
    url: found.html_url,
    description: found.description,
    homepage: found.homepage || null,
    topics: found.topics ?? [],
    /** Its SPDX name. `other` for a licence file that GitHub does not know, null for none. */
    licence: found.license == null ? null : spdx(found.license),
    language: found.language ?? null,
    default_branch: found.default_branch,
    is_private: found.private,
    is_fork: found.fork,
    is_archived: found.archived,
    has_issues: found.has_issues,
    has_discussions: found.has_discussions ?? false,
    stars: counts.stargazerCount,
    forks: counts.forkCount,
    watchers: counts.watchers.totalCount,
    open_issues_and_pull_requests: found.open_issues_count,
    social_preview: { is_custom: counts.usesCustomOpenGraphImage, url: counts.openGraphImageUrl },
    created_at: found.created_at,
    pushed_at: found.pushed_at ?? null,
  };
});
const spdx = ({ spdx_id }: { spdx_id: string | null }): string =>
  spdx_id === null || spdx_id === 'NOASSERTION' ? 'other' : spdx_id;

// ------------------------------------------------------------------------------------------------ its files

const kindOfEntry = { blob: 'file', tree: 'folder', commit: 'submodule' } as const;
const tree = onRepository(
  'repositories.read',
  ofRepository.extend({ ref: reference }),
  async (context, { repository, ref = 'HEAD' }) => {
    const found = await orNull(
      get(
        context,
        `${repos(repository)}/git/trees/${encodeURIComponent(ref)}`,
        z.object({
          sha: z.string(),
          truncated: z.boolean(),
          tree: z.array(
            z.object({
              path: z.string(),
              type: z.enum(['blob', 'tree', 'commit']),
              sha: z.string(),
              size: z.int().optional(),
            }),
          ),
        }),
        { query: { recursive: 1 } },
      ),
    );
    if (found === null) return null;
    return {
      sha: found.sha,
      /** GitHub stops at 100,000 entries. */
      is_whole: !found.truncated,
      entries: found.tree.map(({ path, type, sha, size }) => ({
        path,
        kind: kindOfEntry[type],
        sha,
        size: size ?? null,
      })),
    };
  },
);

/** The largest file that is read as text. What is longer is no text for a person or an agent. */
const mostBytes = 10 * 1024 * 1024;
const contentSchema = z.preprocess(
  (found) => (Array.isArray(found) ? { type: 'dir' } : found),
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('file'),
      path: z.string(),
      sha: z.string(),
      size: z.int(),
      html_url: z.string().nullable(),
      encoding: z.string(),
      content: z.string(),
      submodule_git_url: z.string().optional(),
    }),
    z.object({ type: z.enum(['dir', 'symlink', 'submodule']) }),
  ]),
);

/** Text in UTF-8, or null for anything else. */
function textOf(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const blobSchema = z.object({ sha: z.string(), encoding: z.literal('base64'), content: z.string() });

/**
 * The first answer has an address to download the file with, which lets its holder in, and is not kept. The
 * same bytes are read once more by their id, over an answer that has nothing but them. That one is kept, and
 * has the files over 1 MB too.
 */
async function readFile(
  context: ConnectorContext,
  repository: string,
  place: string,
  ref: string | undefined,
) {
  const asked = { query: { ref }, as: bearer(await signIn(context)), is_unkept: true } as const;
  const found = await orNull(get(context, `${repos(repository)}/${place}`, contentSchema, asked));
  // A folder, a link that leads out of the repository, and the place of another repository.
  if (found === null || found.type !== 'file' || found.submodule_git_url !== undefined) return null;
  const { path, sha, size, html_url, encoding, content } = found;
  let bytes: Uint8Array | null = null;
  if (size <= mostBytes) {
    const blob = await get(context, `${repos(repository)}/git/blobs/${sha}`, blobSchema);
    // Where the path is a link to another file, GitHub's first answer follows it, and the blob may not.
    bytes = Buffer.from(encoding === 'base64' ? content : blob.content, 'base64');
  }
  return { path, url: html_url, sha, size, text: bytes === null ? null : textOf(bytes) };
}

const file = onRepository(
  'repositories.read',
  ofRepository.extend({
    path: z
      .string()
      .min(1)
      .max(1000)
      .refine(
        (path) => !path.split('/').some((part) => ['', '.', '..'].includes(part)),
        'A path in the repository',
      ),
    ref: reference,
  }),
  (context, { repository, path, ref }) => readFile(context, repository, `contents/${inAddress(path)}`, ref),
);

const readme = onRepository(
  'repositories.read',
  ofRepository.extend({ ref: reference }),
  (context, { repository, ref }) => readFile(context, repository, 'readme', ref),
);

// -------------------------------------------------------------------------------------- its community files

const placed = z.object({ html_url: z.string().nullish() }).nullish();
const profileSchema = z.object({
  health_percentage: z.int(),
  updated_at: z.string().nullable(),
  files: z.object({
    code_of_conduct: placed,
    code_of_conduct_file: placed,
    contributing: placed,
    issue_template: placed,
    pull_request_template: placed,
    license: placed,
    readme: placed,
  }),
});
const community = onRepository('repositories.read', ofRepository, async (context, { repository }) => {
  const profile = await get(context, `${repos(repository)}/community/profile`, profileSchema);
  const { repository: more } = await graphql(context, {
    query: communityQuery,
    variables: ownerAndName(repository),
    data: z.object({
      repository: z.object({
        isSecurityPolicyEnabled: z.boolean().nullable(),
        securityPolicyUrl: z.string().nullable(),
        issueTemplates: z.array(z.object({ filename: z.string() })).nullable(),
      }),
    }),
  });
  const { files } = profile;
  const at = (one: z.infer<typeof placed>) => ({ is_there: one != null, url: one?.html_url ?? null });
  const templates = (more.issueTemplates ?? []).map(({ filename }) => filename);
  return {
    health_percentage: profile.health_percentage,
    updated_at: profile.updated_at,
    files: {
      readme: at(files.readme),
      licence: at(files.license),
      contributing: at(files.contributing),
      code_of_conduct: at(files.code_of_conduct_file ?? files.code_of_conduct),
      issue_template: {
        is_there: files.issue_template != null || templates.length > 0,
        url: files.issue_template?.html_url ?? null,
      },
      pull_request_template: at(files.pull_request_template),
      security_policy: {
        is_there: more.isSecurityPolicyEnabled === true,
        url: more.isSecurityPolicyEnabled === true ? more.securityPolicyUrl : null,
      },
    },
    issue_templates: templates,
  };
});

// ---------------------------------------------------------------------------------------------- its traffic

const counted = { count: z.int(), uniques: z.int() };
const daySchema = z.object({ timestamp: z.string(), ...counted });
const daysOf = (days: readonly z.infer<typeof daySchema>[]) =>
  days.map(({ timestamp, count, uniques }) => ({ day: timestamp.slice(0, 10), count, uniques }));

/**
 * GitHub keeps 14 days, and the last of them is not over. The days are UTC. All of it is read each time, so a
 * day that was missed is filled in as long as GitHub has it. Chapter 12 section 4.2.
 */
const traffic = onRepository('traffic.read', ofRepository, async (context, { repository }) => {
  const at = `${repos(repository)}/traffic`;
  const views = await get(context, `${at}/views`, z.object({ ...counted, views: z.array(daySchema) }));
  const clones = await get(context, `${at}/clones`, z.object({ ...counted, clones: z.array(daySchema) }));
  const referrers = await get(
    context,
    `${at}/popular/referrers`,
    z.array(z.object({ referrer: z.string(), ...counted })),
  );
  const paths = await get(
    context,
    `${at}/popular/paths`,
    z.array(z.object({ path: z.string(), title: z.string(), ...counted })),
  );
  return {
    views: { count: views.count, uniques: views.uniques, days: daysOf(views.views) },
    clones: { count: clones.count, uniques: clones.uniques, days: daysOf(clones.clones) },
    /** The ten that sent the most, over the 14 days. */
    referrers,
    paths,
  };
});

const weekSchema = z.object({ week: z.int(), total: z.int(), days: z.array(z.int()).length(7) });
type Week = z.infer<typeof weekSchema>;
/** How many stars came on each day. Who gave them is never read (chapter 12 section 10). */
const starHistory = onRepository(
  'repositories.read',
  ofRepository.extend({ since: z.iso.date().optional(), cursor: addressCursor }),
  async (context, { repository, since, cursor }) => {
    const dayOf = (week: number, day: number) =>
      new Date((week + day * 86_400) * 1000).toISOString().slice(0, 10);
    const { items, next } = await readList<Week[], Week>(context, {
      url: `${repos(repository)}/stargazers/history`,
      query: { per_page: 30 },
      answer: z.array(weekSchema),
      items: (weeks) => weeks,
      from: cursor,
      most_pages: 20,
      ...(since === undefined
        ? {}
        : { enough: (weeks) => weeks.some(({ week }) => dayOf(week, 0) <= since) }),
    });
    const days = items.flatMap(({ week, days: counts }) =>
      counts.map((stars, day) => ({ day: dayOf(week, day), stars })),
    );
    // A week that is not over has a zero for each day that is still to come.
    const today = context.clock.now().toISOString().slice(0, 10);
    return {
      days: days
        .filter(({ day }) => day <= today && (since === undefined || day >= since))
        .sort((one, other) => (one.day < other.day ? -1 : 1)),
      next_cursor: next,
    };
  },
);

// --------------------------------------------------------------------------------------------- its releases

export const releaseSchema = z.object({
  id: z.int(),
  tag_name: z.string(),
  name: z.string().nullable(),
  body: z.string().nullish(),
  html_url: z.string(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  author: userSchema,
  created_at: z.string(),
  published_at: z.string().nullable(),
  assets: z.array(
    z.object({ name: z.string(), download_count: z.int(), size: z.int(), created_at: z.string() }),
  ),
});
const releaseOf = (found: z.infer<typeof releaseSchema>) => ({
  id: found.id,
  tag: found.tag_name,
  name: found.name || found.tag_name,
  body: found.body ?? '',
  url: found.html_url,
  is_draft: found.draft,
  is_prerelease: found.prerelease,
  author: found.author?.login ?? null,
  created_at: found.created_at,
  published_at: found.published_at,
  /** Counted from the beginning, over all of its files. The source archives are not counted by GitHub. */
  downloads: found.assets.reduce((sum, { download_count }) => sum + download_count, 0),
  assets: found.assets.map(({ name, download_count, size, created_at }) => ({
    name,
    downloads: download_count,
    size,
    created_at,
  })),
});

export const releasesOf = (context: ConnectorContext, repository: string, cursor: string | null = null) =>
  readList(context, {
    url: `${repos(repository)}/releases`,
    answer: z.array(releaseSchema),
    items: (found) => found,
    from: cursor,
  });
const releases = onRepository(
  'repositories.read',
  ofRepository.extend({ cursor: addressCursor }),
  async (context, { repository, cursor }) => {
    const { items, next } = await releasesOf(context, repository, cursor);
    return { releases: items.map(releaseOf), next_cursor: next };
  },
);

/** The gate `release_tagged`: a draft has no tag yet, so only what is published is found by one. */
const release = onRepository(
  'repositories.read',
  ofRepository.extend({ tag: z.string().min(1).max(250) }),
  async (context, { repository, tag }) => {
    const url = `${repos(repository)}/releases/tags/${inAddress(tag)}`;
    const found = await orNull(get(context, url, releaseSchema));
    return found === null ? null : releaseOf(found);
  },
);

/** The newest commit of a branch, for what is written on it. */
export async function headOf(context: ConnectorContext, repository: string, branch: string) {
  const url = `${repos(repository)}/git/ref/heads/${inAddress(branch)}`;
  const answer = z.object({ object: z.object({ sha: z.string() }) });
  const found = await orNull(get(context, url, answer));
  return found?.object.sha ?? null;
}
export async function defaultBranchOf(context: ConnectorContext, repository: string): Promise<string> {
  const found = await repositoryAt(context, repository, z.object({ default_branch: z.string() }));
  if (found !== null) return found.default_branch;
  throw problem('not_found', `There is no repository ${repository}`);
}

export const repositoryReads = {
  repositories,
  repository: facts,
  repository_tree: tree,
  repository_file: file,
  repository_readme: readme,
  repository_community_profile: community,
  repository_traffic: traffic,
  repository_star_history: starHistory,
  repository_releases: releases,
  repository_release: release,
};
