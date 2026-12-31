/** Puts an item into the plan, and changes one that waits. Chapter 21 section 3, chapter 08 section 2. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { waits } from '../machines/index.ts';
import { findProduct, mustBeInUse, type Product } from '../products/index.ts';
import { changedIn, columnsOf, contentOf, type ProposeInput, type ReviseInput } from './item-content.ts';
import { aboutItem, findItem } from './items.ts';
import { keepLeftOut, leftOutOf, lockProductPlan, openPlan, recordPlanChange } from './plan-row.ts';
import { judgedDays } from './revision-checks.ts';
import { runOf } from './run.ts';
import { disputedWordsOf, isSameItem, sayingOf } from './same-item.ts';
import { sameWords, wasUndone } from './waiting.ts';

const dayMs = 86_400_000;
const spacedRecordKinds = new Set(['site_page', 'store_listing', 'venue_listing']);

function pageUrlKey(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
  return `${parsed.origin}${pathname}`.toLowerCase();
}

function evidenceOf(raw: unknown): { url?: string | null; record?: { kind: string; id: string } | null }[] {
  return Array.isArray(raw)
    ? raw.filter(
        (one): one is { url?: string | null; record?: { kind: string; id: string } | null } =>
          typeof one === 'object' && one !== null,
      )
    : [];
}

/** Stable identifiers of the page or listing an item changes, for 28-day spacing (08 §2 step 5). */
function pageOrListingSubjects(item: {
  readonly surface: string;
  readonly standing_kind: string | null;
  readonly venue_id: string | null;
  readonly evidence: unknown;
}): { keys: Set<string>; urls: Set<string>; recordIds: Set<string> } {
  const keys = new Set<string>();
  const urls = new Set<string>();
  const recordIds = new Set<string>();
  for (const entry of evidenceOf(item.evidence)) {
    const record = entry.record;
    if (record !== null && record !== undefined && spacedRecordKinds.has(record.kind)) {
      keys.add(`${record.kind}:${record.id}`);
      recordIds.add(record.id);
    }
    if (
      typeof entry.url === 'string' &&
      (item.surface === 'search' || item.surface === 'answers' || item.surface === 'stores')
    ) {
      const normalized = pageUrlKey(entry.url);
      if (normalized !== null) {
        keys.add(`url:${normalized}`);
        urls.add(normalized);
      }
    }
  }
  if (item.surface === 'stores' && item.standing_kind === 'listing_change' && item.venue_id !== null) {
    keys.add(`store_venue:${item.venue_id}`);
  }
  return { keys, urls, recordIds };
}

/** Refuses a second change to the same page or listing inside the 28-day window (08 §2 step 5). */
async function assertSubjectSpacing(
  ctx: WriteContext,
  productId: string,
  content: {
    readonly title: string;
    readonly surface: string;
    readonly standing_kind: string | null;
    readonly venue_id: string | null;
    readonly evidence: unknown;
  },
  excludeItemId?: string,
): Promise<void> {
  const mine = pageOrListingSubjects(content);
  if (mine.keys.size === 0) return;
  const cutoff = new Date(ctx.now.getTime() - judgedDays * dayMs);
  const active = await ctx.trx
    .selectFrom('plan_items')
    .select(['id', 'title', 'surface', 'standing_kind', 'venue_id', 'evidence'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', 'in', ['proposed', 'accepted', 'running', 'done'])
    .$if(excludeItemId !== undefined, (query) => query.where('id', '!=', excludeItemId ?? ''))
    .where(sql<boolean>`coalesce(done_at, accepted_at, updated_at, created_at) > ${cutoff}`)
    .execute();
  for (const other of active) {
    const theirs = pageOrListingSubjects(other);
    const shared = [...mine.keys].find((key) => theirs.keys.has(key));
    if (shared !== undefined) {
      throw refuse.state(
        'accepted',
        `The same page or listing already has a plan item ("${other.title}") inside the ${judgedDays}-day window.`,
        'plan.item_get',
      );
    }
  }
  const revisionMatchTargets = new Set<string>(mine.urls);
  for (const url of mine.urls) revisionMatchTargets.add(sameWords(url));
  if (content.surface === 'search' || content.surface === 'stores' || content.surface === 'answers') {
    revisionMatchTargets.add(sameWords(content.title));
  }
  const sitePageIds = [...mine.keys]
    .filter((key) => key.startsWith('site_page:'))
    .map((key) => key.slice('site_page:'.length));
  if (sitePageIds.length > 0) {
    const pages = await ctx.trx
      .selectFrom('site_pages')
      .select('url')
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', sitePageIds)
      .execute();
    for (const page of pages) {
      const normalized = pageUrlKey(page.url);
      if (normalized !== null) {
        revisionMatchTargets.add(normalized);
        revisionMatchTargets.add(sameWords(normalized));
      }
      revisionMatchTargets.add(sameWords(page.url));
    }
  }
  if (
    content.surface === 'stores' &&
    content.standing_kind === 'listing_change' &&
    content.venue_id !== null
  ) {
    const venue = await ctx.trx
      .selectFrom('venues')
      .select('name')
      .where('id', '=', content.venue_id)
      .executeTakeFirst();
    if (venue !== undefined) revisionMatchTargets.add(sameWords(venue.name));
  }
  const recentRevisions = await ctx.trx
    .selectFrom('revisions')
    .select(['id', 'subject', sql<Date>`coalesce(applied_at, defaulted_at, decided_at, updated_at)`.as('at')])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', 'in', ['accepted', 'applied'])
    .where(sql<boolean>`coalesce(applied_at, defaulted_at, decided_at, updated_at) > ${cutoff}`)
    .execute();
  for (const rev of recentRevisions) {
    const revWords = sameWords(rev.subject);
    const revUrl = pageUrlKey(rev.subject);
    if (revisionMatchTargets.has(revWords) || (revUrl !== null && revisionMatchTargets.has(revUrl))) {
      throw refuse.state(
        'accepted',
        `The revision ${rev.id} changed "${rev.subject}" on ${rev.at.toISOString().slice(0, 10)}. Keep changes to the same page or listing ${judgedDays} days apart.`,
        'revision.get',
      );
    }
  }
}

const comparisonPlaybooks = new Set(['search.comparison_page', 'search.comparison']);
const refreshOrMergePlaybooks = new Set([
  'search.page_refresh',
  'search.refresh',
  'search.pages_merge',
  'search.merge',
  'search.consolidate',
]);
const isNewPagePlaybook = (key: string | null | undefined): boolean =>
  key !== null &&
  key !== undefined &&
  !refreshOrMergePlaybooks.has(key) &&
  (key.endsWith('_new') || comparisonPlaybooks.has(key));
const comparisonCap = 5;
const newPagesPerWindowCap = 4;

/** Enforces the 5-comparison-page product cap and 4-new-pages-per-window cap (09 §5.2). */
async function assertPageCaps(
  ctx: WriteContext,
  productId: string,
  content: {
    readonly title: string;
    readonly surface: string;
    readonly playbook_key?: string | null;
    readonly evidence?: unknown;
  },
  excludeItemId?: string,
): Promise<void> {
  if (content.surface !== 'search') return;
  const playbookKey = content.playbook_key ?? null;
  if (playbookKey !== null && refreshOrMergePlaybooks.has(playbookKey)) return;
  const referencedPageIds = evidenceOf(content.evidence).flatMap(({ record }) =>
    record?.kind === 'site_page' ? [record.id] : [],
  );
  const referencedComparison =
    playbookKey === null &&
    referencedPageIds.length > 0 &&
    (await ctx.trx
      .selectFrom('site_pages')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .where('id', 'in', referencedPageIds)
      .where('kind', '=', 'comparison')
      .where('state', '!=', 'retired')
      .executeTakeFirst()) !== undefined;
  const isComparison = comparisonPlaybooks.has(playbookKey ?? '') || referencedComparison;
  const isNewPage = isNewPagePlaybook(playbookKey);
  if (!isComparison && !isNewPage) return;
  const cutoff = new Date(ctx.now.getTime() - judgedDays * dayMs);
  const existing = await ctx.trx
    .selectFrom('plan_items')
    .select(['id', 'playbook_key', 'evidence', 'created_at', 'accepted_at', 'done_at'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('surface', '=', 'search')
    .where('state', 'in', ['proposed', 'accepted', 'running', 'done'])
    .$if(excludeItemId !== undefined, (query) => query.where('id', '!=', excludeItemId ?? ''))
    .execute();
  if (isComparison) {
    const existingPages = await ctx.trx
      .selectFrom('site_pages')
      .select(['id', 'url'])
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .where('kind', '=', 'comparison')
      .where('state', '!=', 'retired')
      .execute();
    const countedPageIds = new Set(existingPages.map(({ id }) => id));
    const countedUrls = new Set(
      existingPages.flatMap(({ url }) => {
        const key = pageUrlKey(url);
        return key === null ? [] : [key];
      }),
    );
    let comparisons = existingPages.length;
    for (const one of existing) {
      if (!comparisonPlaybooks.has(one.playbook_key ?? '')) continue;
      const entries = evidenceOf(one.evidence);
      const alreadyCounted = entries.some(({ record, url }) => {
        if (record?.kind === 'site_page' && countedPageIds.has(record.id)) return true;
        const normalized = typeof url === 'string' ? pageUrlKey(url) : null;
        return normalized !== null && countedUrls.has(normalized);
      });
      if (!alreadyCounted) comparisons += 1;
    }
    if (comparisons >= comparisonCap) {
      throw refuse.limit(`At most ${comparisonCap} comparison or alternatives pages per product.`);
    }
  }
  if (isNewPage) {
    const inWindow = existing.filter(
      (one) =>
        isNewPagePlaybook(one.playbook_key) && (one.done_at ?? one.accepted_at ?? one.created_at) > cutoff,
    ).length;
    if (inWindow >= newPagesPerWindowCap) {
      throw refuse.limit(
        `At most ${newPagesPerWindowCap} new pages per product in one ${judgedDays}-day window.`,
      );
    }
  }
}

/** The Planner returned. An item of a person's own is no plan, and leaves the product where it is. */
async function plannerReturned(ctx: WriteContext, product: Pick<Product, 'id' | 'state'>): Promise<boolean> {
  if (product.state !== 'planning' || ctx.caller.kind !== 'platform_agent') return false;
  await ctx.transition({ table: 'products', id: product.id, from: ['planning'], to: 'plan_proposed' });
  return true;
}

/** Answers the id of the item. The same words as an item that is open are that item. */
export async function proposeItem(ctx: WriteContext, input: ProposeInput): Promise<string> {
  const { product_id, run_id, left_out, ...given } = input;
  await lockProductPlan(ctx, product_id);
  const product = await findProduct(ctx, product_id, true);
  mustBeInUse(product);
  const runId = await runOf(ctx, run_id, product.id);
  const plan = await openPlan(ctx, product.id, runId);

  const items = await ctx.trx
    .selectFrom('plan_items')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('plan_id', '=', plan.id)
    .execute();
  const same = items.filter((item) => isSameItem(sayingOf(item), given));
  const open = same.find(({ state }) => state === 'proposed' || state === 'accepted' || state === 'running');
  if (open !== undefined) {
    ctx.record(aboutItem(open));
    ctx.show({ item: open.id });
    // Whatever became of the item, the run says what it left out, and that it is back.
    const isListed = left_out !== undefined && (await keepLeftOut(ctx, plan, left_out));
    const isBack = await plannerReturned(ctx, product);
    if (!isListed && !isBack) ctx.unchanged();
    return open.id;
  }
  // What a person said no to stays that, also after the item was changed and says something else now.
  const refusedBefore =
    same.find(({ state }) => state === 'disputed') ??
    items.find((item) => disputedWordsOf(item).some((held) => isSameItem(held, given)));
  if (refusedBefore !== undefined) {
    const words = `A person disputed this item: "${refusedBefore.dispute_reason ?? ''}". It is proposed again only when something about it changed.`;
    throw refusedBefore.state === 'disputed'
      ? refuse.state('disputed', words, 'plan.item_revise')
      : refuse.state(refusedBefore.state, words, 'plan.item_get');
  }
  const content = await contentOf(ctx, product.id, given, null);
  await assertSubjectSpacing(ctx, product.id, content);
  await assertPageCaps(ctx, product.id, content);
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('plan_items')
    .values({
      id,
      org_id: ctx.orgId,
      product_id: product.id,
      plan_id: plan.id,
      ...columnsOf(content),
      ...(await waits.planItem(ctx.port, { product_id: product.id, ...content })),
      proposed_by: ctx.who.membership_id,
      proposed_via_login_id: ctx.who.login_id,
      proposed_run_id: runId,
    })
    .execute();
  // What a person proposes is no longer a tactic that was left out. A run says itself what it left out.
  const leftOut =
    left_out ?? leftOutOf(plan).filter(({ what }) => sameWords(what) !== sameWords(content.title));
  await recordPlanChange(
    ctx,
    plan,
    { item_id: id, title: content.title, change: 'proposed' },
    runId,
    leftOut,
  );
  await ctx.created({ table: 'plan_items', id, state: 'proposed', product_id: product.id });
  ctx.record(aboutItem({ id, title: content.title, product_id: product.id }));
  ctx.show({ item: id });
  await plannerReturned(ctx, product);
  return id;
}

/** Answers the id of the item, which waits for an answer afterwards. */
export async function reviseItem(ctx: WriteContext, input: ReviseInput): Promise<string> {
  const { item_id, run_id, left_out, ...given } = input;
  const preview = await findItem(ctx, item_id);
  await lockProductPlan(ctx, preview.product_id);
  const product = await findProduct(ctx, preview.product_id, true);
  mustBeInUse(product);
  const held = await findItem(ctx, item_id, true);
  if (held.state !== 'proposed' && held.state !== 'disputed') {
    throw refuse.state(
      held.state,
      'Only an item that is proposed or disputed is changed. Dispute it first, or propose another.',
      held.state === 'accepted' || held.state === 'running' ? 'plan.item_dispute' : 'plan.item_propose',
    );
  }
  const runId = await runOf(ctx, run_id, product.id);
  const content = await contentOf(ctx, product.id, given, held);
  const changed = changedIn(content, held);
  if (changed.length === 0) {
    throw refuse.state(held.state, 'Nothing about the item would change. Say what is different.');
  }
  await assertSubjectSpacing(ctx, product.id, content, held.id);
  await assertPageCaps(ctx, product.id, content, held.id);

  // An agent does not go back to words that a person said no to.
  if (
    ctx.caller.kind === 'platform_agent' &&
    changed.some((field) => field === 'title' || field === 'detail') &&
    disputedWordsOf(held).some((said) => isSameItem(said, content))
  ) {
    throw refuse.state(
      held.state,
      `A person disputed these words: "${held.dispute_reason ?? ''}". Say something else, or withdraw the item.`,
      'plan.item_withdraw',
    );
  }

  const wait = await waits.planItem(ctx.port, { product_id: product.id, ...content });
  const isAnswered =
    held.state === 'disputed' || held.disputed_at !== null || (await wasUndone(ctx, 'plan_item', held.id));
  const set = {
    ...columnsOf(content),
    ...wait,
    // A person who disputed it or took the default back has answered, and decides themselves, whatever it says now.
    ...(isAnswered ? { default_action: 'wait' } : {}),
    proposed_run_id: runId ?? held.proposed_run_id,
  };
  if (held.state === 'disputed') {
    await ctx.transition({
      table: 'plan_items',
      id: held.id,
      from: ['disputed'],
      to: 'proposed',
      set: { ...set, defaulted_at: null, accepted_at: null, accepted_by: null, accepted_via_login_id: null },
    });
  } else {
    await ctx.trx
      .updateTable('plan_items')
      .set(set)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', held.id)
      .execute();
    await ctx.emit({
      name: 'plan_item.revised',
      record: { kind: 'plan_item', id: held.id },
      product_id: product.id,
      state_before: 'proposed',
      state_after: 'proposed',
    });
  }
  const plan = await openPlan(ctx, product.id, runId);
  await recordPlanChange(
    ctx,
    plan,
    { item_id: held.id, title: content.title, change: 'revised' },
    runId,
    left_out,
  );
  if (runId !== null) await plannerReturned(ctx, product);
  ctx.record(aboutItem({ id: held.id, title: content.title, product_id: product.id }));
  ctx.audit({ details: { changed } });
  return held.id;
}
