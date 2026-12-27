/** Pull requests on the connected repository, and the notice to IndexNow after one. Chapter 09 sections 4 and 5.3. */
import { randomBytes } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type PullRequest } from '@superseo/api-contract/ops/main/source';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  askIndexNow,
  askRepository,
  changesOf,
  findDraft,
  keyFile,
  mayOpen,
  noticesOf,
  type OwnSite,
  pauseMs,
  readPullRequests,
  showProduct,
  showPullRequests,
  sitesOf,
  toldLately,
  touchedBy,
  workOn,
} from '../../../domain/sources/index.ts';
import { readCursor, toPage } from '../../../page.ts';

const counted = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

async function showOne(ctx: ReadContext, of: { placement_id?: string; draft_id?: string }) {
  // The newest of a draft: the one that waits or was refused, or the last that was opened.
  const [row] = await readPullRequests(ctx, of, { limit: 1 });
  if (row === undefined) throw refuse.notFound('pull request');
  if (row.product_id !== null) {
    ctx.inScope(row.product_id);
    await showProduct(ctx, row.product_id);
  } else if (ctx.productId !== null) throw refuse.scope();
  const [shown] = await showPullRequests(ctx, [row]);
  return { row, shown: shown as PullRequest };
}

export default mainPart(contracts, {
  'source.pull_request_open': {
    async acts_on(ctx, input) {
      const draft = await findDraft(ctx, input.draft_id);
      return {
        product_id: draft.product_id,
        venue_id: draft.venue_id,
        record: { kind: 'draft', id: draft.id },
      };
    },
    async would(ctx, input) {
      const draft = await findDraft(ctx, input.draft_id);
      const { files, target, replaces, open, most } = await mayOpen(ctx, draft, false);
      const closes =
        replaces === null ? '' : ` It closes pull request ${replaces.pr_number}, which it replaces.`;
      return {
        what:
          `Opens a pull request on ${target.repository} that changes ${counted(files.length, 'file')}: ` +
          `“${draft.title}”.${closes} ${open} of ${most} are open there now. Merging it stays with you.`,
        cost_micros: 0,
      };
    },
    async run(ctx, input) {
      const draft = await findDraft(ctx, input.draft_id, true);
      await workOn(ctx, draft.product_id);
      const { version, files, target, replaces } = await mayOpen(ctx, draft, true);
      await askRepository(ctx, draft, {
        version_id: version.id,
        source_id: target.source.id,
        now: ctx.now,
        who: ctx.who,
      });
      await ctx.enqueue({
        kind: 'send.pull_request',
        payload: { draft_id: draft.id },
        key: `send.pull_request:${draft.id}`,
      });
      ctx.record({ kind: 'draft', id: draft.id, name: draft.title, product_id: draft.product_id });
      ctx.audit({
        details: {
          repository: target.repository,
          version: version.version,
          files: files.length,
          replaces: replaces?.pr_number ?? null,
        },
      });
      return (await showOne(ctx, { draft_id: draft.id })).shown;
    },
  },

  'source.pull_request_list': {
    async run(ctx, input) {
      const productId = input.product_id ?? ctx.productId ?? undefined;
      if (input.product_id !== undefined) await showProduct(ctx, input.product_id);
      const rows = await readPullRequests(
        ctx,
        { product_id: productId, repository: input.repository, states: input.states },
        { after: readCursor(input.cursor), limit: input.limit + 1 },
      );
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.at, row.id],
        (row) => row,
      );
      return { ...page, items: await showPullRequests(ctx, page.items) };
    },
  },

  'source.pull_request_get': {
    async run(ctx, input) {
      const { placement_id, draft_id } = input;
      if ((placement_id === undefined) === (draft_id === undefined)) {
        throw refuse.invalid('placement_id', 'Give placement_id or draft_id, and one of them alone.');
      }
      const { row, shown } = await showOne(ctx, {
        ...(placement_id === undefined ? {} : { placement_id }),
        ...(draft_id === undefined ? {} : { draft_id }),
      });
      return {
        ...shown,
        description: row.description,
        change_set: changesOf(row).map(({ path, before, after, url }) => ({
          path,
          change:
            before === null
              ? ('added' as const)
              : after === null
                ? ('removed' as const)
                : ('changed' as const),
          before,
          after,
          url: url ?? null,
        })),
        checked_at: row.checked_at?.toISOString() ?? null,
        indexnow: row.placement_id === null ? [] : await noticesFor(ctx, row.placement_id),
      };
    },
  },

  'source.indexnow_submit': {
    async acts_on(ctx, input) {
      const placement = await findPlacement(ctx, input.placement_id);
      return {
        product_id: placement.product_id,
        venue_id: placement.venue_id,
        record: { kind: 'placement', id: placement.id },
      };
    },
    async run(ctx, input) {
      const placement = await findPlacement(ctx, input.placement_id, true);
      if (placement.route !== 'pull_request' || placement.product_id === null) {
        throw refuse.state('no change to the site', 'Only a change that a pull request made has addresses.');
      }
      if (placement.live_verified_at === null) {
        throw refuse.state(
          'not live',
          'The engines are told once the change was seen live.',
          'placement.check',
        );
      }
      await workOn(ctx, placement.product_id);
      const touched = await touchedBy(ctx, placement);
      if (touched.length === 0) {
        throw refuse.state('without an address', 'None of its files is known as a page of the site.');
      }
      const { sites, without } = await sitesOf(ctx, placement.product_id, touched, true);
      if (sites.length === 0) {
        const hosts = [...new Set(touched.map(({ host }) => host))].join(', ');
        throw refuse.state(
          'without its site',
          `The product has no site at ${hosts}. Add it first.`,
          'source.add',
        );
      }
      const told = await toldLately(
        ctx,
        sites.flatMap(({ urls }) => urls),
        ctx.now,
      );
      const toSend: OwnSite[] = [];
      const answers: {
        source_id: string;
        state: 'needs_key_file' | 'queued';
        urls: string[];
        key_file: { url: string; text: string };
      }[] = [];
      for (const site of sites) {
        const { source, origin } = site;
        const urls = site.urls.filter((url) => !told.has(url));
        if (urls.length === 0) continue;
        const key = source.indexnow_key ?? randomBytes(16).toString('hex');
        if (source.indexnow_key === null) {
          await ctx.trx
            .updateTable('product_sources')
            .set({ indexnow_key: key })
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', source.id)
            .execute();
        } else toSend.push({ ...site, urls });
        const state = source.indexnow_key === null ? 'needs_key_file' : 'queued';
        answers.push({ source_id: source.id, state, urls, key_file: keyFile(origin, key) });
      }
      if (answers.length === 0) {
        const last = Math.min(...[...told.values()].map((at) => at.getTime()));
        throw refuse.limit(
          'The engines were told of these addresses less than ten minutes ago.',
          new Date(last + pauseMs),
        );
      }
      if (toSend.length > 0) {
        await askIndexNow(ctx, placement, toSend, ctx.now);
        await ctx.enqueue({
          kind: 'send.indexnow',
          payload: { placement_id: placement.id },
          key: `send.indexnow:${placement.id}`,
        });
      }
      ctx.record({ kind: 'placement', id: placement.id, product_id: placement.product_id });
      ctx.audit({
        details: {
          sites: answers.map(({ source_id, state, urls }) => ({ source_id, state, addresses: urls.length })),
          left_out: without.length + told.size,
        },
      });
      return {
        placement_id: placement.id,
        sites: answers,
        left_out: [
          ...without.map((url) => ({ url, reason: 'no_site' as const })),
          ...[...told.keys()].map((url) => ({ url, reason: 'told_lately' as const })),
        ],
      };
    },
  },
});

/** What the engines were told of the change, the newest first. */
async function noticesFor(ctx: ReadContext, placementId: string) {
  const notices = noticesOf(await findPlacement(ctx, placementId));
  return notices.toSorted((a, b) => Date.parse(b.asked_at) - Date.parse(a.asked_at));
}

async function findPlacement(ctx: ReadContext, id: string, lock = false) {
  let query = ctx.trx
    .selectFrom('placements')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const placement = await query.executeTakeFirst();
  if (placement === undefined) throw refuse.notFound('placement');
  ctx.inScope(placement.product_id);
  return placement;
}
