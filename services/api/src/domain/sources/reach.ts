/**
 * Reading outside for a READ: through the browser's fetch, a connector or the file store. No change calls these.
 * Chapter 04 section 2, chapter 24 section 10.
 */
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { RecognizedLink } from '@superseo/api-contract/ops/main/source';
import type { Answer } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import type { OutsideText, ReadContext } from '../../context.ts';
import { namedBy } from '../../pipeline/who.ts';
import { nameOf } from './show.ts';
import { type Source, seenRepository, whyUnseen } from './store.ts';

/** The most characters of one file or page that an answer holds. */
export const longestText = 100_000;

/** What an operation inside this one answered. Its refusal is the refusal of the whole. */
export function dataOf<Data>(answer: Answer<Data>): Data {
  if (answer.status === 'ok') return answer.data;
  if (answer.status === 'refused') throw new RefusedError(answer.refusal);
  throw refuse.state('waiting', 'It needs a yes first.', 'approval.list');
}

/** One address, as plainly as the site gives it. */
async function fetched(ctx: ReadContext, url: string, raw: boolean) {
  const answer = await ctx.call('browser.fetch', { url, raw });
  const { status } = dataOf(answer);
  const text = 'outside' in answer ? (answer.outside ?? []) : [];
  return { status, text };
}

export interface Reachable {
  readonly reachable: boolean;
  /** Why not, in a sentence. */
  readonly reason: string | null;
}

/** Whether the link of a person answers, for `product.links_check`. Nothing is stored. */
export async function reach(ctx: ReadContext, link: Pick<RecognizedLink, 'url'>): Promise<Reachable> {
  const answer = await ctx.call('browser.fetch', { url: link.url });
  if (answer.status !== 'ok') {
    const said = answer.status === 'refused' ? answer.refusal.next?.text : undefined;
    return { reachable: false, reason: said ?? 'It could not be opened.' };
  }
  const { status } = answer.data;
  if (status >= 200 && status < 400) return { reachable: true, reason: null };
  if (status === 404 || status === 410) return { reachable: false, reason: 'Not found' };
  if (status === 401 || status === 403)
    return { reachable: false, reason: 'It cannot be read without a sign-in' };
  return { reachable: false, reason: `It answered with the error ${status}` };
}

export interface ReadText {
  /** The file, or the address of the page. */
  readonly path: string;
  readonly address: string | null;
  readonly fields: Record<string, unknown> | null;
  readonly text: readonly OutsideText[];
}

/** A path that stays inside the repository. */
const plainPath = (path: string): boolean =>
  !/^[/\\~]|\\|\p{Cc}/u.test(path) && !path.split('/').some((part) => part === '.' || part === '..');

const fileSchema = z.object({ text: z.string().nullable() });
const treeSchema = z.object({
  entries: z.array(z.object({ path: z.string(), kind: z.enum(['file', 'folder', 'submodule']) })),
});

const repoTreeLimit = 150;
const priorityRootManifests = new Set([
  'package.json',
  'package.swift',
  'pyproject.toml',
  'cargo.toml',
  'go.mod',
  'gemfile',
  'composer.json',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'readme.md',
  'license',
  'security.md',
  'contributing.md',
  'changelog.md',
]);

function pickRepoFiles(paths: readonly string[]): string[] {
  const rank = (path: string): number => {
    const lower = path.toLowerCase();
    const depth = path.split('/').length;
    if (priorityRootManifests.has(lower)) return 0;
    if (lower.startsWith('docs/') && lower.endsWith('.md')) return 1;
    if (depth === 1) return 2;
    if (
      depth <= 3 &&
      (lower.startsWith('src/') ||
        lower.startsWith('sources/') ||
        lower.startsWith('app/') ||
        lower.startsWith('apps/') ||
        lower.startsWith('packages/') ||
        lower.startsWith('lib/') ||
        lower.startsWith('cmd/'))
    ) {
      return 3;
    }
    return 4 + Math.min(depth, 5);
  };
  return [...paths].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).slice(0, repoTreeLimit);
}

async function readRepository(
  ctx: ReadContext,
  source: Source,
  path: string,
  includeTree = false,
): Promise<ReadText> {
  if (!plainPath(path))
    throw refuse.invalid('path', 'A file inside the repository, such as docs/install.md.');
  const { repository } = source;
  if (repository === null) {
    throw refuse.state('without a repository', 'Pick the repository first.', 'source.update');
  }
  const inUrl = path.split('/').map(encodeURIComponent).join('/');
  const address = `https://github.com/${repository}/blob/HEAD/${inUrl}`;
  if (source.connection_id !== null) {
    if ((await seenRepository(ctx.trx, ctx.orgId, repository)) === null) {
      const { text, operation } = await whyUnseen(ctx.trx, ctx.orgId, repository);
      // An admin took it out of what is read. What GitHub itself took away, GitHub says.
      if (operation === 'connection.update') throw refuse.state('not read', text, operation);
    }
    const got = await ctx.connectors.call(ctx.port, {
      provider: 'github',
      connection_id: source.connection_id,
      method: 'repository_file',
      args: { repository, path },
    });
    if (got === null) throw refuse.notFound('file');
    const { text } = fileSchema.parse(got);
    if (text === null) throw refuse.invalid('path', 'This file holds no text.');
    const blocks: OutsideText[] = [{ from: repository, source: address, read_at: ctx.now, text }];
    let fields: Record<string, unknown> | null = null;
    if (includeTree) {
      try {
        const treeRaw = await ctx.connectors.call(ctx.port, {
          provider: 'github',
          connection_id: source.connection_id,
          method: 'repository_tree',
          args: { repository, ref: 'HEAD' },
        });
        const treeParsed = treeSchema.safeParse(treeRaw);
        if (treeParsed.success) {
          const allFiles = treeParsed.data.entries
            .filter((entry) => entry.kind === 'file')
            .map((entry) => entry.path);
          const selectedPaths = pickRepoFiles(allFiles);
          if (selectedPaths.length > 0) {
            fields = { files: selectedPaths, total_files: allFiles.length };
            blocks.push({
              from: repository,
              source: `https://github.com/${repository}/tree/HEAD`,
              read_at: ctx.now,
              text: `Repository files (${selectedPaths.length} of ${allFiles.length}):\n${selectedPaths.join('\n')}`,
            });
          }
        }
      } catch {
        // Optional enrichment: keep README read working if tree lookup is unavailable.
      }
    }
    return {
      path,
      address,
      fields,
      text: blocks,
    };
  }
  const { status, text } = await fetched(
    ctx,
    `https://raw.githubusercontent.com/${repository}/HEAD/${inUrl}`,
    true,
  );
  if (status !== 200) throw refuse.notFound('file');
  return { path, address, fields: null, text };
}

/** The address itself, or another page of the same site. */
function pageOfSource(source: Source, path: string | undefined): string {
  const own = source.url ?? '';
  if (path === undefined) return own;
  // A path is taken from the root of the site, whether it begins with a slash or not.
  const base = `${new URL(own).origin}/`;
  const asked = URL.canParse(path) ? path : path.replace(/^\/+/, '');
  if (!URL.canParse(asked, base)) throw refuse.invalid('path', 'A page of this source, such as /pricing.');
  const page = new URL(asked, base);
  if (page.origin !== new URL(own).origin) {
    throw refuse.invalid('path', `Only pages of ${new URL(own).host} are read here.`);
  }
  page.hash = '';
  return page.href;
}

async function readPage(ctx: ReadContext, url: string): Promise<ReadText> {
  const { status, text } = await fetched(ctx, url, false);
  if (status === 404 || status === 410) throw refuse.notFound('page');
  if (status >= 400) throw refuse.state('not readable', `The page answered with the error ${status}.`);
  return { path: url, address: url, fields: null, text };
}

/** Words that somebody wrote in the store. A count, a mark and an empty field say nothing to anybody. */
const holdsText = (value: unknown): boolean =>
  typeof value === 'string'
    ? value !== ''
    : typeof value === 'object' && value !== null && Object.values(value).some(holdsText);

async function readListing(ctx: ReadContext, source: Source, address: string | null): Promise<ReadText> {
  const newest = await ctx.trx
    .selectFrom('store_listings')
    .select(['fields', 'last_checked_at'])
    .where('org_id', '=', ctx.orgId)
    .where('product_source_id', '=', source.id)
    .orderBy('read_at', 'desc')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  if (newest !== undefined) {
    const fields = Object.entries(newest.fields as Record<string, unknown>);
    const at = address ?? source.store_item_id ?? '';
    return {
      path: at,
      address,
      fields: Object.fromEntries(fields.filter(([, value]) => !holdsText(value))),
      // The description goes first: a reader that takes one text of a listing takes that one.
      text: fields
        .filter(([, value]) => holdsText(value))
        .sort(([a], [b]) => Number(b === 'description') - Number(a === 'description'))
        .map(([name, value]) => ({
          from: nameOf(source),
          source: `${at}, the field ${name}`,
          read_at: newest.last_checked_at,
          text: typeof value === 'string' ? value : JSON.stringify(value),
        })),
    };
  }
  if (address === null) throw refuse.state('not read yet', 'The collectors read a listing once a day.');
  return readPage(ctx, address);
}

const isText = (type: string): boolean =>
  /^text\/|^application\/(?:json|xml|yaml|x-yaml|xhtml\+xml|rtf)\b|\+(?:json|xml)\b/.test(type);

async function readUpload(ctx: ReadContext, fileId: string): Promise<ReadText> {
  const file = await ctx.trx
    .selectFrom('files')
    .select(['name', 'r2_key', 'content_type', 'size_bytes', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', fileId)
    .executeTakeFirst();
  const stored =
    file === undefined || !['ready', 'preparing'].includes(file.state)
      ? null
      : await ctx.files.get(file.r2_key);
  if (file === undefined || (stored === null && file.state !== 'preparing')) throw refuse.notFound('file');
  // The bytes may be there before a job has looked for them, and what was announced is what may be read.
  const isWhole =
    stored !== null &&
    (file.state === 'ready' ||
      (stored.size_bytes === Number(file.size_bytes) && stored.content_type === file.content_type));
  if (!isWhole) {
    throw refuse.state('not there yet', 'The file is still on its way. Read it again when it arrived.');
  }
  if (!isText(file.content_type)) {
    throw refuse.state('no text', 'Open the file itself to read it.', 'file.get');
  }
  // A character takes at most four bytes, and nothing past the cut is needed.
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of stored.body) {
    parts.push(part);
    size += part.byteLength;
    if (size > (longestText + 1) * 4) break;
  }
  return {
    path: file.name,
    address: null,
    fields: null,
    text: [
      {
        from: file.name,
        source: `file ${fileId}`,
        read_at: ctx.now,
        text: Buffer.concat(parts).toString('utf8'),
      },
    ],
  };
}

/** One file or page of a source. `listing` is the address of the store page. */
export function readSource(
  ctx: ReadContext,
  source: Source,
  { path, listing }: { path?: string | undefined; listing: string | null },
): Promise<ReadText> {
  if (source.kind === 'repository')
    return readRepository(ctx, source, path ?? 'README.md', path === undefined);
  if (path !== undefined && source.url === null) {
    throw refuse.invalid('path', 'This source is one page. Leave the path out.');
  }
  if (source.kind === 'store_listing') {
    if (path !== undefined) throw refuse.invalid('path', 'A listing is one page. Leave the path out.');
    return readListing(ctx, source, listing);
  }
  if (source.file_id !== null) return readUpload(ctx, source.file_id);
  return readPage(ctx, pageOfSource(source, path));
}

/** Who read which file or page of a source: a reader of a customer's own text is on record. Chapter 26. */
export async function logReading(ctx: ReadContext, source: Source, path: string): Promise<void> {
  await ctx.trx
    .insertInto('access_log')
    .values({
      org_id: ctx.orgId,
      operation: ctx.operation,
      kind: 'repository_file',
      record_kind: 'product_source',
      record_id: source.id,
      subject: `${nameOf(source, path)}: ${path}`,
      ...namedBy(ctx.caller),
    })
    .execute();
}
