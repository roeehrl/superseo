/**
 * What is looked at before a person decides on a revision: the places, the 28 days of its subject, the budgets and the
 * facts. It is read each time, because all four can change while it waits. Chapter 15 section 12.3, chapter 18a
 * section 9.5.
 */
import { textTier } from '@superseo/api-contract/manifest/guardrails';
import type { Wire } from '@superseo/api-contract/ops';
import type { RevisionDiff, revisionCheckSchema } from '@superseo/api-contract/ops/main/revision';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { fitsBudgets } from '../machines/conditions.ts';
import { readShownBudgets } from '../runs/budgets.ts';
import { placesOf } from '../venues/index.ts';
import { byIds, present } from './names.ts';
import { sameWords } from './waiting.ts';

type Check = Wire<z.output<typeof revisionCheckSchema>>;
type Missing = Check['missing'][number];

/** A change is judged for so long, and nothing else changes on its subject meanwhile. */
export const judgedDays = 28;
const day = 86_400_000;

interface About {
  readonly id: string | null;
  readonly product_id: string;
  readonly campaign_id: string;
  readonly subject: string;
  readonly diff?: unknown;
}

/** Normalized URL or path token for matching page/listing targets across differently worded subjects. */
function pageKeyOf(raw: string): string | null {
  const trimmed = raw.trim().replace(/[.,;:!?)]+$/, '');
  if (URL.canParse(trimmed)) {
    const parsed = new URL(trimmed);
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    return `url:${parsed.hostname.toLowerCase()}${path.toLowerCase()}`;
  }
  if (/^\/[a-z0-9._-]+(?:\/[a-z0-9._-]*)*\/?$/i.test(trimmed)) {
    return `path:${(trimmed.replace(/\/+$/, '') || '/').toLowerCase()}`;
  }
  return null;
}

/** Structured target keys embedded in a revision's subject or diff lines. */
export function targetKeysOf(subject: string, diff?: unknown): Set<string> {
  const keys = new Set<string>();
  const subjectKey = pageKeyOf(subject);
  if (subjectKey !== null) keys.add(subjectKey);
  const urlMatches = subject.match(/https?:\/\/[^\s,;)"]+/gi) ?? [];
  for (const match of urlMatches) {
    const key = pageKeyOf(match);
    if (key !== null) keys.add(key);
  }
  if (diff !== null && typeof diff === 'object') {
    const candidate = diff as Partial<
      Record<'added' | 'removed' | 'changed', readonly Record<string, unknown>[]>
    >;
    const lines = [
      ...(Array.isArray(candidate.added) ? candidate.added : []),
      ...(Array.isArray(candidate.removed) ? candidate.removed : []),
      ...(Array.isArray(candidate.changed) ? candidate.changed : []),
    ];
    for (const line of lines) {
      if (line.part === 'place' && typeof line.venue_id === 'string') keys.add(`place:${line.venue_id}`);
      if (typeof line.task_id === 'string') keys.add(`task:${line.task_id}`);
      if (typeof line.what === 'string') {
        const lineUrls = line.what.match(/https?:\/\/[^\s,;)"]+/gi) ?? [];
        for (const match of lineUrls) {
          const key = pageKeyOf(match);
          if (key !== null) keys.add(key);
        }
        const pathMatch = /(?:^|\s)(\/[a-z0-9._-]+(?:\/[a-z0-9._-]*)*)(?=\s|$)/i.exec(line.what);
        if (pathMatch?.[1] !== undefined) {
          const key = pageKeyOf(pathMatch[1]);
          if (key !== null) keys.add(key);
        }
      }
    }
  }
  return keys;
}

/** Structured target keys for one diff line, used to prevent two changes on one page/listing/task in a single diff. */
export function lineTargetsOf(line: {
  readonly what: string;
  readonly part: string;
  readonly venue_id: string | null;
  readonly task_id: string | null;
}): string[] {
  const keys = new Set<string>();
  if (line.task_id !== null) keys.add(`task:${line.task_id}`);
  if (line.part === 'place' && line.venue_id !== null) keys.add(`place:${line.venue_id}`);
  const lineUrls = line.what.match(/https?:\/\/[^\s,;)"]+/gi) ?? [];
  for (const match of lineUrls) {
    const key = pageKeyOf(match);
    if (key !== null) keys.add(key);
  }
  const pathMatch = /(?:^|\s)(\/[a-z0-9._-]+(?:\/[a-z0-9._-]*)*)(?=\s|$)/i.exec(line.what);
  if (pathMatch?.[1] !== undefined) {
    const key = pageKeyOf(pathMatch[1]);
    if (key !== null) keys.add(key);
  }
  return [...keys];
}

/** What the subject of a setting is called. These belong to a campaign, and each campaign has its own. */
const setting =
  /^(?:(?:the|its|campaign|campaign's) )*(?:(?:short )?name|brief|goal|language|kind|audience|places?|venues?|accounts?|budget|pace|pacing|schedule|cadence|tone|voice|tasks?)(?: of the campaign)?$/;

/**
 * A page or a listing is one thing whatever the campaign, however its subject writes it: an address, a path or "App
 * Store listing, English". So a subject is taken for one unless it names a setting of the campaign.
 */
const isShared = (subject: string): boolean => !setting.test(sameWords(subject));

/** Revisions that changed the same subject or structured target in the last 28 days, or are being applied to it. */
export async function changedLately(ctx: ReadContext, about: About) {
  const rows = await ctx.trx
    .selectFrom('revisions')
    .select([
      'id',
      'subject',
      'diff',
      'campaign_id',
      sql<Date>`coalesce(applied_at, defaulted_at, decided_at, updated_at)`.as('at'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', about.product_id)
    .where('state', 'in', ['accepted', 'applied'])
    .where(
      sql<boolean>`coalesce(applied_at, defaulted_at, decided_at, updated_at) > ${new Date(ctx.now.getTime() - judgedDays * day)}`,
    )
    .$if(about.id !== null, (query) => query.where('id', '!=', about.id ?? ''))
    .execute();
  const wantedTargets = targetKeysOf(about.subject, about.diff);
  return rows.filter((row) => {
    if (
      sameWords(row.subject) === sameWords(about.subject) &&
      (row.campaign_id === about.campaign_id || isShared(about.subject))
    ) {
      return true;
    }
    if (wantedTargets.size === 0) return false;
    const heldTargets = targetKeysOf(row.subject, row.diff);
    return [...wantedTargets].some((key) => heldTargets.has(key));
  });
}

async function rulebook(ctx: ReadContext, diff: RevisionDiff): Promise<Check> {
  const lines = [...diff.added, ...diff.changed].filter(({ venue_id }) => venue_id !== null);
  const ids = present(lines.map(({ venue_id }) => venue_id));
  const entries =
    ids.length === 0 ? [] : await ctx.trx.selectFrom('venues').selectAll().where('id', 'in', ids).execute();
  const places = new Map((await placesOf(ctx, entries)).map((place) => [place.entry.id, place]));
  const missing: Missing[] = [];
  const add = (id: string, says: string) => {
    if (!missing.some((one) => one.says === says)) missing.push({ says, record: { kind: 'venue', id } });
  };
  for (const { venue_id, route, text_tier } of lines) {
    const place = places.get(venue_id ?? '');
    if (place === undefined) continue;
    const { id, name } = place.entry;
    const { post_route, reply_route } = place.routes;
    if (place.is_paused) add(id, `Your organization paused ${name}.`);
    // By hand always works: it is the person's own act.
    if (route !== null && route !== 'by_hand' && route !== post_route && route !== reply_route) {
      add(id, `${name} takes no work by the route ${route}.`);
    }
    if (text_tier !== null && textTier(text_tier).strictness < textTier(place.text_tier).strictness) {
      add(id, `${name} allows ${textTier(place.text_tier).name} at the most.`);
    }
  }
  return { check: 'rulebook', passed: missing.length === 0, missing, looked_at: places.size };
}

async function oneChange(ctx: ReadContext, about: About): Promise<Check> {
  const others = await changedLately(ctx, about);
  return {
    check: 'one_change',
    passed: others.length === 0,
    missing: others.map(({ id, at }) => ({
      says: `Another revision changed "${about.subject}" on ${at.toISOString().slice(0, 10)}, and is judged for ${judgedDays} days.`,
      record: { kind: 'revision', id },
    })),
    looked_at: 1,
  };
}

async function budget(ctx: ReadContext, { product_id, campaign_id }: About): Promise<Check> {
  const budgets = await readShownBudgets(
    ctx,
    sql`b.period = 'month' and (b.subject = 'organization' or (b.subject = 'product' and b.product_id = ${product_id})
      or (b.subject = 'campaign' and b.campaign_id = ${campaign_id}))`,
  );
  const passed = await fitsBudgets(ctx, { productId: product_id, campaignId: campaign_id });
  return {
    check: 'budget',
    passed,
    missing: passed
      ? []
      : [{ says: 'A budget of this month is used up, so nothing new is made with it.', record: null }],
    looked_at: budgets.length,
  };
}

async function factSheet(ctx: ReadContext, diff: RevisionDiff): Promise<Check> {
  const ids = [...diff.added, ...diff.changed].flatMap(({ fact_ids }) => fact_ids);
  const facts = await byIds(ids, (wanted) =>
    ctx.trx
      .selectFrom('facts')
      .select(['id', 'statement', 'state'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', wanted)
      .execute(),
  );
  const open = [...facts.values()].filter(({ state }) => state !== 'confirmed');
  return {
    check: 'fact_sheet',
    passed: open.length === 0,
    missing: open.map(({ id, statement, state }) => ({
      says: `The fact "${statement}" is ${state}, and no text uses it before it is confirmed.`,
      record: { kind: 'fact', id },
    })),
    looked_at: facts.size,
  };
}

export async function checksOf(ctx: ReadContext, about: About, diff: RevisionDiff): Promise<Check[]> {
  const withDiff = about.diff === undefined ? { ...about, diff } : about;
  return [
    await rulebook(ctx, diff),
    await oneChange(ctx, withDiff),
    await budget(ctx, withDiff),
    await factSheet(ctx, diff),
  ];
}
