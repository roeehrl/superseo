/** A product's links, repositories and documents. Chapter 02 section 4, chapter 09 section 3, chapter 20. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/source';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  findSource,
  listingAddress,
  logReading,
  longestText,
  markFacts,
  mustBeThere,
  nameOf,
  readSource,
  recognizeLink,
  repositoryAddress,
  repositoryPattern,
  type Source,
  seenRepository,
  showProduct,
  showSource,
  showSources,
  storeSource,
  whyUnseen,
  workOn,
} from '../../../domain/sources/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** An upload that is there, of this product or of none. */
async function checkUpload(ctx: ReadContext, fileId: string, productId: string): Promise<void> {
  const file = await ctx.trx
    .selectFrom('files')
    .select(['kind', 'state', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', fileId)
    .where('state', '<>', 'deleted')
    .executeTakeFirst();
  if (file === undefined || (file.product_id !== null && file.product_id !== productId)) {
    throw refuse.notFound('file');
  }
  if (file.kind !== 'upload') throw refuse.invalid('file_id', 'An uploaded file, and no export or capture.');
  if (file.state !== 'ready') throw refuse.state(file.state, 'Wait until the upload is ready.', 'file.get');
}

function linkOf(url: string, kind: 'site' | 'documents' | undefined) {
  const link = recognizeLink(url);
  if (link === null)
    throw refuse.invalid('url', 'An address on the public web, such as https://example.com.');
  if (kind === undefined || kind === link.kind) return link;
  if (link.kind !== 'site' && link.kind !== 'documents') {
    throw refuse.invalid('kind', 'The address says what this link is. Leave the kind out.');
  }
  return { ...link, kind };
}

/** " 3 facts that came from it are marked." */
const factsWords = (count: number): string =>
  count === 0
    ? 'No fact came from it.'
    : `${count} ${count === 1 ? 'fact that came from it is' : 'facts that came from it are'} marked, and stay on the sheet.`;

async function standingFacts(ctx: ReadContext, source: Source): Promise<number> {
  const { n } = await ctx.trx
    .selectFrom('facts')
    .select((eb) => eb.fn.countAll<number>().as('n'))
    .where('org_id', '=', ctx.orgId)
    .where('source_id', '=', source.id)
    .where('state', 'in', ['proposed', 'confirmed'])
    .executeTakeFirstOrThrow();
  return Number(n);
}

const about = (source: Source) => ({
  kind: 'product_source',
  id: source.id,
  product_id: source.product_id,
  ...(source.file_id === null ? { name: nameOf(source) } : {}),
});

async function readForChange(ctx: ReadContext, id: string, lock = false): Promise<Source> {
  const source = await findSource(ctx, id, lock);
  mustBeThere(source);
  return source;
}

/** The repository that a person picked, as columns of the source. */
async function picked(ctx: WriteContext, source: Source, repository: string) {
  if (!repositoryPattern.test(repository)) throw refuse.invalid('repository', 'owner/name, as on GitHub.');
  const seen = await seenRepository(ctx.trx, ctx.orgId, repository);
  if (seen === null) {
    const { text, operation } = await whyUnseen(ctx.trx, ctx.orgId, repository);
    throw refuse.invalid('repository', `${text} The operation is ${operation}.`);
  }
  const other = await ctx.trx
    .selectFrom('product_sources')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', source.product_id)
    .where('id', '<>', source.id)
    .where((eb) => eb(eb.fn('lower', ['repository']), '=', seen.repository.toLowerCase()))
    .where('removed_at', 'is', null)
    .executeTakeFirst();
  if (other !== undefined) {
    throw refuse.state('there', 'Another source of the product is this repository.', 'source.list');
  }
  const connected = {
    repository: seen.repository,
    connection_id: seen.connection_id,
    github_installation_id: seen.installation_id,
    read_route: 'github_app',
  };
  const isAnother = seen.repository.toLowerCase() !== source.repository?.toLowerCase();
  return {
    isAnother,
    values: isAnother
      ? {
          ...connected,
          url: repositoryAddress(seen.repository),
          // What was read is of the repository before.
          read_state: 'pending',
          read_error: null,
          last_read_at: null,
          read_count: 0,
          learned: {},
          // Its folders and its branch are those of the other one.
          pr_paths: [] as string[],
          pr_base_branch: null,
        }
      : connected,
  };
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((value) => b.includes(value));

export default mainPart(contracts, {
  'source.list': {
    async run(ctx, input) {
      const { product_id: productId, kinds, read_states: readStates } = input;
      if (productId !== undefined) await showProduct(ctx, productId);
      const rows = await ctx.trx
        .selectFrom('product_sources')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) => query.where('product_id', '=', productId ?? ''))
        .$if(kinds !== undefined, (query) => query.where('kind', 'in', kinds ?? []))
        .$if(readStates !== undefined, (query) => query.where('read_state', 'in', readStates ?? []))
        .$if(!input.with_removed, (query) => query.where('removed_at', 'is', null))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showSources(ctx, page.items) };
    },
  },

  'source.add': {
    async run(ctx, input) {
      await workOn(ctx, input.product_id);
      if ((input.url === undefined) === (input.file_id === undefined)) {
        throw refuse.invalid('url', 'Give either url or file_id.');
      }
      if (input.file_id !== undefined) {
        if (input.kind === 'site') throw refuse.invalid('kind', 'An upload is documents.');
        await checkUpload(ctx, input.file_id, input.product_id);
      }
      const from =
        input.file_id === undefined
          ? { link: linkOf(input.url ?? '', input.kind) }
          : { file_id: input.file_id };
      const source = await storeSource(ctx, { product_id: input.product_id, from, is_demo: input.is_demo });
      ctx.record(about(source));
      ctx.audit({ details: { kind: source.kind } });
      return showSource(ctx, source.id);
    },
  },

  'source.update': {
    async run(ctx, input) {
      const { source_id: id, repository, pr_paths: paths, pr_base_branch: branch, is_demo: isDemo } = input;
      const source = await readForChange(ctx, id, true);
      await workOn(ctx, source.product_id);
      const isOfRepository = repository !== undefined || paths !== undefined || branch !== undefined;
      if (!isOfRepository && isDemo === undefined) {
        throw refuse.invalid('repository', 'Give repository, pr_paths, pr_base_branch or is_demo.');
      }
      if (isOfRepository && source.kind !== 'repository') {
        throw refuse.invalid('source_id', 'Only a repository has folders and a branch. Add its link first.');
      }
      const repo = repository === undefined ? null : await picked(ctx, source, repository);
      const folders =
        paths === undefined ? undefined : [...new Set(paths.map((path) => path.replace(/\/+$/, '')))];
      const values = {
        ...repo?.values,
        ...(folders === undefined ? {} : { pr_paths: folders }),
        ...(branch === undefined ? {} : { pr_base_branch: branch }),
        ...(isDemo === undefined ? {} : { is_demo: isDemo }),
      };
      const isSame = Object.entries(values).every(([column, value]) => {
        const held = source[column as keyof Source];
        return Array.isArray(value) && Array.isArray(held)
          ? sameList(value, held as string[])
          : held === value;
      });
      ctx.record(about(source));
      if (isSame) {
        ctx.unchanged();
        return showSource(ctx, source.id);
      }
      await ctx.trx
        .updateTable('product_sources')
        .set(values)
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', source.id)
        .execute();
      const marked = repo?.isAnother === true ? await markFacts(ctx.trx, ctx.orgId, source.id, ctx.now) : 0;
      ctx.audit({
        details: {
          changed: Object.keys(input).filter((name) => name !== 'source_id'),
          ...(marked === 0 ? {} : { facts_marked: marked }),
        },
      });
      return showSource(ctx, source.id);
    },
  },

  'source.remove': {
    async would(ctx, input) {
      const source = await readForChange(ctx, input.source_id);
      await workOn(ctx, source.product_id);
      const [shown] = await showSources(ctx, [source]);
      const pulls =
        source.kind === 'repository' && source.pr_paths.length > 0
          ? ' No pull request can be opened on it any more.'
          : '';
      return {
        what: `${shown?.name ?? 'The source'} is not read any more. ${factsWords(await standingFacts(ctx, source))}${pulls}`,
      };
    },
    async run(ctx, input) {
      const source = await readForChange(ctx, input.source_id, true);
      await workOn(ctx, source.product_id);
      await ctx.trx
        .updateTable('product_sources')
        .set({
          removed_at: ctx.now,
          removed_by: ctx.who.membership_id,
          removed_via_login_id: ctx.who.login_id,
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', source.id)
        .execute();
      const marked = await markFacts(ctx.trx, ctx.orgId, source.id, ctx.now);
      ctx.record(about(source));
      ctx.audit({ details: { facts_marked: marked } });
      return { source: await showSource(ctx, source.id), facts_marked: marked };
    },
  },

  'source.read': {
    leaves_log: true,
    async run(ctx, input) {
      const source = await readForChange(ctx, input.source_id);
      const listing =
        source.url ??
        (source.store === null || source.store_item_id === null
          ? null
          : listingAddress(source.store, source.store_item_id, source.storefront));
      const read = await readSource(ctx, source, { path: input.path, listing });
      await logReading(ctx, source, read.path);
      for (const part of read.text) ctx.outside({ ...part, text: part.text.slice(0, longestText) });
      await showProduct(ctx, source.product_id);
      return {
        source_id: source.id,
        kind: source.kind as 'site' | 'store_listing' | 'repository' | 'documents',
        path: read.path,
        address: read.address,
        read_at: ctx.now,
        fields: read.fields,
        is_cut: read.text.some(({ text }) => text.length > longestText),
      };
    },
  },
});
