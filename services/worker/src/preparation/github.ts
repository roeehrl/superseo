/** Only structured checks leave this module. Never pass repository text into agent instructions. */
import { z } from 'zod';
import type { Asks } from '../github_jobs/reading.ts';

const facts = z.object({
  repository: z.string(),
  is_private: z.boolean(),
  is_archived: z.boolean(),
  language: z.string().nullable(),
  licence: z.string().nullable(),
  stars: z.number(),
  topics: z.array(z.string()),
  homepage: z.string().nullable(),
  description: z.string().nullable(),
  social_preview: z.object({ is_custom: z.boolean() }),
});
const tree = z.object({
  is_whole: z.boolean(),
  entries: z.array(z.object({ path: z.string(), kind: z.string() })),
});
const file = z.object({ text: z.string().nullable() }).nullable();
const search = z.object({ total: z.number(), is_whole: z.boolean() });

export async function inspectRepository(host: Asks, repository: string) {
  const repo = await host.ask('repository', { repository }, facts);
  if (repo.is_private || repo.is_archived || repo.repository.toLowerCase() !== repository.toLowerCase())
    return null;
  const files = await host.ask('repository_tree', { repository }, tree);
  const paths = new Set(files.entries.filter((x) => x.kind === 'file').map((x) => x.path));
  const status = (yes: boolean) => (yes ? 'found' : files.is_whole ? 'missing' : 'unknown (partial tree)');
  const manifest = paths.has('server.json')
    ? await host.ask('repository_file', { repository, path: 'server.json' }, file)
    : null;
  let registry = paths.has('server.json') ? 'unable to read the manifest' : status(false);
  if (manifest?.text) {
    try {
      const valid = z
        .object({
          name: z.string().min(1),
          version: z.string().min(1),
          description: z.string().min(1),
          packages: z.array(z.object({ identifier: z.string().min(1) })).optional(),
          remotes: z.array(z.object({ url: z.string().url() })).optional(),
        })
        .safeParse(JSON.parse(manifest.text));
      registry =
        valid.success && (valid.data.packages?.length || valid.data.remotes?.length)
          ? 'basic fields present'
          : 'missing required metadata or transport';
    } catch {
      registry = 'invalid JSON';
    }
  }
  return {
    repo,
    paths,
    registry,
    claude: status(
      [...paths].some(
        (p) => p.endsWith('.mcpb') || p === '.claude-plugin/plugin.json' || p === 'manifest.json',
      ),
    ),
    summary: [
      repository,
      repo.licence ? 'license detected' : 'license unverified',
      `README ${status(paths.has('README.md'))}`,
      `${repo.stars} stars`,
    ].join(' · '),
  };
}

export type Repository = NonNullable<Awaited<ReturnType<typeof inspectRepository>>>;
export const lists = new Map([
  ['jaywcjlove/awesome-mac', ['README.md', 'README-zh.md', 'README-ja.md', 'README-ko.md']],
  ['ichait/awesome-macos', ['README.md']],
  ['serhii-londar/open-source-mac-os-apps', ['applications.json']],
  ['hesreallyhim/awesome-claude-code', ['README.md']],
]);

export async function inspectList(host: Asks, repo: Repository, target: string) {
  const paths = lists.get(target.toLowerCase());
  if (!paths)
    return 'This list has no verified file mapping. Check the contribution rules before preparing an entry.';
  const project = repo.repo.repository;
  const slug = project.split('/')[1];
  if (!slug || !/^[a-zA-Z0-9_.-]+$/.test(slug)) throw new Error('Invalid repository name');
  const results: string[] = [];
  for (const path of paths) {
    const source = await host.ask('repository_file', { repository: target, path }, file);
    if (!source?.text) {
      results.push(`${path} unavailable`);
      continue;
    }
    const lower = source.text.toLowerCase();
    results.push(
      path +
        (lower.includes(project.toLowerCase())
          ? ' already links the repository'
          : lower.includes(slug.toLowerCase())
            ? ' contains a possible match'
            : ' has no name match'),
    );
  }
  for (const kind of ['issue', 'pull_request'] as const) {
    const found = await host.ask('search_issues', { query: `repo:${target} "${slug}"`, kind }, search);
    results.push(
      `${found.total} matching ${kind === 'issue' ? 'issues' : 'pull requests'}${found.is_whole ? '' : ' (partial)'}`,
    );
  }
  return `${results.join(' · ')}.`;
}
