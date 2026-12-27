/**
 * What a lesson rests on: each reference opened, whether there is enough of it, and whether any of it holds text
 * from outside. All of it is decided here by code and never by a model's word. Chapter 16 sections 7.2 and 7.3.
 */
import { guardrailFlags, observabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import type { Confidence } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import {
  type LessonEvidenceKind,
  type LessonEvidenceRef,
  lessonEvidenceRefSchema,
} from '@superseo/api-contract/ops/main/lesson';
import { storedFlagShape } from '@superseo/guardrails/shapes';
import { sql } from 'kysely';
import { z } from 'zod';
import type { OutsideText, ReadContext } from '../../context.ts';
import { evidenceOf, showInsights } from '../metrics/insights.ts';
import { levelsOf } from '../runs/index.ts';
import { groupBy } from './group.ts';

/** A result that says one thing of one task, as a check counts it. */
interface Fact {
  /** What it says: facts with the same words here point the same way. */
  readonly says: string;
  readonly task: string;
}

export interface Evidence extends LessonEvidenceRef {
  readonly product_id: string | null;
  readonly text: string;
  readonly at: Date | null;
  readonly confidence: Confidence | null;
  readonly facts: readonly Fact[];
  /** What the person decided. The same words three times are a lesson. Null: it is no decision. */
  readonly decision: string | null;
  /** Why it is no evidence of anything. */
  readonly unfit: string | null;
  /** Whose words it holds. Null: it holds none from outside. */
  readonly outside_source: string | null;
  readonly outside: OutsideText | null;
}

/** `org_lessons.evidence`, whoever wrote it. */
export const refsOf = (stored: unknown): LessonEvidenceRef[] =>
  z
    .array(z.unknown())
    .parse(stored)
    .flatMap((one) => lessonEvidenceRefSchema.safeParse(one).data ?? []);

const nothing = {
  confidence: null,
  facts: [],
  decision: null,
  unfit: null,
  outside_source: null,
  outside: null,
} as const;
const day = (at: Date | string | null): string =>
  at === null ? '' : typeof at === 'string' ? at.slice(0, 10) : at.toISOString().slice(0, 10);

type Reader = (ctx: ReadContext, ids: readonly string[]) => Promise<Evidence[]>;

interface CheckRow {
  readonly id: string;
  readonly product_id: string;
  readonly task: string;
  readonly check_key: string;
  readonly description: string;
  readonly result: string;
  readonly checked_at: Date | null;
}
const checkRows = async (ctx: ReadContext, ids: readonly string[]): Promise<CheckRow[]> =>
  ids.length === 0
    ? []
    : (
        await sql<CheckRow>`
          select id, product_id, coalesce(task_id, placement_id, id) as task, check_key, description, result, checked_at
          from mechanism_checks where org_id = ${ctx.orgId} and id = any(${[...ids]}::uuid[])`.execute(
          ctx.trx,
        )
      ).rows;
const factOf = ({ check_key, result, task }: CheckRow): Fact[] =>
  result === 'unknown' ? [] : [{ says: `${check_key}: ${result}`, task }];

const checkIds = (evidence: readonly string[]): string[] =>
  evidence.flatMap((one) => (one.startsWith('check:') ? [one.slice('check:'.length)] : []));

/** A decision of a person, or why it is none. What the platform decided by default says nothing of what they want. */
const byPerson = (
  words: string | null,
  row: { by: string | null; defaulted_at: Date | null },
): Pick<Evidence, 'decision' | 'unfit'> => {
  if (row.defaulted_at !== null) {
    return { decision: null, unfit: 'the platform decided it because nobody answered' };
  }
  if (words === null || row.by === null) return { decision: null, unfit: 'no person decided it' };
  return { decision: words, unfit: null };
};

const readers: Readonly<Record<LessonEvidenceKind, Reader>> = {
  async insight(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('insights')
      .selectAll()
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', [...ids])
      .execute();
    const shown = await showInsights(ctx, rows);
    const checks = await checkRows(
      ctx,
      rows.flatMap((row) => checkIds(evidenceOf(row))),
    );
    return shown.map((insight): Evidence => {
      const own = checks.filter(({ id }) => insight.evidence.includes(`check:${id}`));
      const isWeak = insight.confidence === 'possible' || insight.confidence === 'too_few_to_tell';
      return {
        ...nothing,
        kind: 'insight',
        id: insight.id,
        product_id: insight.product_id,
        text: insight.sentence,
        at: insight.created_at,
        confidence: insight.confidence,
        facts:
          insight.confidence !== 'fact'
            ? []
            : own.length > 0
              ? own.flatMap(factOf)
              : [{ says: `${insight.surface}: ${insight.kind}: ${insight.mechanism}`, task: insight.id }],
        unfit: isWeak
          ? 'it is not strong enough yet'
          : ['disputed', 'dismissed', 'superseded'].includes(insight.state)
            ? `it is ${insight.state}`
            : null,
      };
    });
  },

  async check(ctx, ids) {
    return (await checkRows(ctx, ids)).map((row): Evidence => {
      const name = row.description === '' ? row.check_key : row.description;
      const seen = { fired: 'it was seen', did_not_fire: 'it was not seen' }[row.result];
      return {
        ...nothing,
        kind: 'check',
        id: row.id,
        product_id: row.product_id,
        text: `${name}: ${seen ?? 'nobody knows yet'}`,
        at: row.checked_at,
        confidence: seen === undefined ? null : 'fact',
        facts: factOf(row),
        unfit: seen === undefined ? 'its result is not known' : null,
      };
    });
  },

  async reading(ctx, ids) {
    const { rows } = await sql<{
      id: string;
      product_id: string;
      block_start: string;
      block_end: string;
      read_at: Date | null;
    }>`
      select id, product_id, block_start::text, block_end::text, read_at from readings
      where org_id = ${ctx.orgId} and id = any(${[...ids]}::uuid[])`.execute(ctx.trx);
    return rows.map(
      (row): Evidence => ({
        ...nothing,
        kind: 'reading',
        id: row.id,
        product_id: row.product_id,
        text: `The reading of ${row.block_start} to ${row.block_end}`,
        at: row.read_at,
        unfit: row.read_at === null ? 'it has not been read yet' : null,
      }),
    );
  },

  async revision(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('revisions')
      .select([
        'id',
        'product_id',
        'subject',
        'state',
        'decided_by',
        'decided_at',
        'defaulted_at',
        'rejected_reason',
        'undone_at',
        'undone_by',
        'undo_reason',
      ])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', [...ids])
      .execute();
    return rows.map((row): Evidence => {
      // An undo is a decision of the person, whoever took the one before it.
      const isUndone = row.undone_by !== null;
      const outcome = isUndone
        ? 'undone'
        : row.state === 'rejected'
          ? 'rejected'
          : row.state === 'accepted' || row.state === 'applied'
            ? 'accepted'
            : null;
      const reason = isUndone ? row.undo_reason : row.rejected_reason;
      return {
        ...nothing,
        kind: 'revision',
        id: row.id,
        product_id: row.product_id,
        text: `A change of ${row.subject} was ${outcome ?? 'proposed'}${reason ? `: ${reason}` : ''}`,
        at: isUndone ? row.undone_at : row.decided_at,
        ...byPerson(outcome === null ? null : `revision ${row.subject} ${outcome}`, {
          by: isUndone ? row.undone_by : row.decided_by,
          defaulted_at: isUndone ? null : row.defaulted_at,
        }),
      };
    });
  },

  async plan_item(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('plan_items')
      .select([
        'id',
        'product_id',
        'surface',
        'title',
        'defaulted_at',
        'accepted_by',
        'accepted_at',
        'disputed_by',
        'disputed_at',
        'dispute_reason',
        'withdrawn_by',
        'withdrawn_at',
        'withdrawn_reason',
      ])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', [...ids])
      .execute();
    return rows.map((row): Evidence => {
      const [outcome, by, at, reason] =
        row.withdrawn_by !== null
          ? (['withdrawn', row.withdrawn_by, row.withdrawn_at, row.withdrawn_reason] as const)
          : row.disputed_by !== null
            ? (['disputed', row.disputed_by, row.disputed_at, row.dispute_reason] as const)
            : row.accepted_by !== null
              ? (['accepted', row.accepted_by, row.accepted_at, null] as const)
              : ([null, null, null, null] as const);
      return {
        ...nothing,
        kind: 'plan_item',
        id: row.id,
        product_id: row.product_id,
        text: `"${row.title}" was ${outcome ?? 'proposed'}${reason ? `: ${reason}` : ''}`,
        at,
        ...byPerson(outcome === null ? null : `plan item of ${row.surface} ${outcome}`, {
          by,
          // A person who takes back what the platform accepted has decided it themselves.
          defaulted_at: outcome === 'disputed' || outcome === 'withdrawn' ? null : row.defaulted_at,
        }),
      };
    });
  },

  async draft(ctx, ids) {
    const { rows } = await sql<{
      id: string;
      product_id: string;
      text_kind: string | null;
      title: string;
      edits: number;
      at: Date | null;
      is_mail: boolean;
    }>`
      select d.id, d.product_id, d.text_kind, d.title, count(v.id)::int as edits, max(v.created_at) as at,
        d.mailbox_id is not null as is_mail
      from drafts d
      left join draft_versions v on v.org_id = d.org_id and v.draft_id = d.id and v.version > 1
        and v.author_kind = 'person'
      where d.org_id = ${ctx.orgId} and d.id = any(${[...ids]}::uuid[])
      group by d.id`.execute(ctx.trx);
    return rows.map(
      (row): Evidence => ({
        ...nothing,
        kind: 'draft',
        id: row.id,
        product_id: row.product_id,
        text: `${row.is_mail || row.title === '' ? 'A draft' : `"${row.title}"`} was rewritten by a person ${row.edits === 1 ? 'once' : `${row.edits} times`}`,
        at: row.at,
        decision: row.edits === 0 ? null : `draft ${row.text_kind ?? 'text'} rewritten`,
        unfit: row.is_mail
          ? 'the content of mail is never evidence. Count the kinds of reply instead'
          : row.edits === 0
            ? 'no person changed it'
            : null,
      }),
    );
  },

  async send_back(ctx, ids) {
    const { rows } = await sql<{
      id: string;
      product_id: string;
      task: string;
      title: string;
      flags: unknown;
      ran_at: Date | null;
      is_mail: boolean;
    }>`
      select g.id, g.product_id, coalesce(d.task_id, d.id) as task, d.title, g.flags, g.ran_at,
        d.mailbox_id is not null as is_mail
      from guardrail_checks g
      join draft_versions v on v.org_id = g.org_id and v.id = g.draft_version_id
      join drafts d on d.org_id = v.org_id and d.id = v.draft_id
      where g.org_id = ${ctx.orgId} and g.id = any(${[...ids]}::uuid[])
        and g.check_key = 'reviewer'`.execute(ctx.trx);
    return rows.map((row): Evidence => {
      // One that a person accepted was no fault of the text, and one that says that nobody read it is no flag.
      const flags = new Map(
        z
          .array(storedFlagShape)
          .parse(row.flags)
          .filter(({ accepted, level }) => accepted === undefined && level !== 'not_run')
          .map(({ flag }) => [flag, guardrailFlags.find(({ key }) => key === flag)?.meaning ?? flag]),
      );
      const isBack = flags.size > 0;
      return {
        ...nothing,
        kind: 'send_back',
        id: row.id,
        product_id: row.product_id,
        // The closed words of the flag alone. The words of the text that it points at stay with the draft.
        text: `${row.is_mail || row.title === '' ? 'A draft' : `"${row.title}"`} was ${isBack ? `sent back by the Reviewer: ${[...flags.values()].join('. ')}` : 'read by the Reviewer'}`,
        at: row.ran_at,
        confidence: isBack && !row.is_mail ? 'fact' : null,
        facts: row.is_mail
          ? []
          : [...flags.keys()].map((flag) => ({ says: `reviewer: ${flag}`, task: row.task })),
        unfit: row.is_mail
          ? 'the content of mail is never evidence. Count the kinds of reply instead'
          : isBack
            ? null
            : 'the Reviewer sent nothing back there',
      };
    });
  },

  async veto(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('org_knowledge_prefs as p')
      .innerJoin('knowledge_items as k', 'k.id', 'p.item_id')
      .select([
        'p.id',
        'p.item_id',
        'p.product_id',
        'p.kind',
        'p.reason',
        'p.set_by',
        'p.created_at',
        'k.title',
      ])
      .where('p.org_id', '=', ctx.orgId)
      .where('p.id', 'in', [...ids])
      .execute();
    // An organization that sees outcomes alone reads no title of the knowledge base (16 section 13.2).
    const levels = await levelsOf(ctx);
    const isNamed =
      observabilityLevel(levels('shared_knowledge')).rank >= observabilityLevel('summaries').rank;
    return rows.map(
      (row): Evidence => ({
        ...nothing,
        kind: 'veto',
        id: row.id,
        product_id: row.product_id,
        text: `${isNamed ? `"${row.title}"` : 'A tactic'} was ${row.kind === 'veto' ? 'vetoed' : 'pinned'}${row.reason ? `: ${row.reason}` : ''}`,
        at: row.created_at,
        ...(row.kind === 'veto'
          ? // By the item, for the organization and for each product: vetoes of other tactics are other decisions.
            byPerson(`veto ${row.item_id}`, { by: row.set_by, defaulted_at: null })
          : { decision: null, unfit: 'it is a pin and no veto' }),
      }),
    );
  },

  async placement(ctx, ids) {
    const { rows } = await sql<{
      id: string;
      product_id: string | null;
      task: string;
      url: string;
      venue: string;
      live_verified_at: Date | null;
      removed_at: Date | null;
      removed_reason: string | null;
      removed_rule: string | null;
    }>`
      select p.id, p.product_id, coalesce(p.task_id, p.id) as task, p.url, v.name as venue, p.live_verified_at,
        p.removed_at, p.removed_reason, p.removed_rule
      from placements p join venues v on v.id = p.venue_id
      where p.org_id = ${ctx.orgId} and p.id = any(${[...ids]}::uuid[])`.execute(ctx.trx);
    return rows.map((row): Evidence => {
      const note = [row.removed_reason, row.removed_rule].filter((text) => text).join('\n');
      const became = row.removed_at !== null ? 'removed' : row.live_verified_at !== null ? 'live' : null;
      return {
        ...nothing,
        kind: 'placement',
        id: row.id,
        product_id: row.product_id,
        text: `A post at ${row.venue} ${became === 'removed' ? 'was removed' : became === 'live' ? 'was seen live' : 'was recorded'}`,
        at: row.removed_at ?? row.live_verified_at,
        confidence: became === null ? null : 'fact',
        facts: became === null ? [] : [{ says: `placement: ${became}`, task: row.task }],
        outside_source: note === '' ? `a page at ${row.venue}` : `a moderator's note at ${row.venue}`,
        outside:
          note === ''
            ? null
            : {
                from: `a note at ${row.venue}`,
                source: row.url,
                read_at: (row.removed_at ?? ctx.now).toISOString(),
                text: note,
              },
      };
    });
  },

  async opportunity(ctx, ids) {
    const { rows } = await sql<{
      id: string;
      product_id: string;
      venue: string;
      url: string;
      title: string;
      extract: string;
      seen_at: Date;
      placement_id: string | null;
    }>`
      select o.id, o.product_id, v.name as venue, o.url, o.title, o.extract, o.seen_at, o.placement_id
      from opportunities o join venues v on v.id = o.venue_id
      where o.org_id = ${ctx.orgId} and o.id = any(${[...ids]}::uuid[])`.execute(ctx.trx);
    return rows.map((row): Evidence => {
      const what = row.placement_id === null ? 'a conversation' : 'a reply';
      return {
        ...nothing,
        kind: 'opportunity',
        id: row.id,
        product_id: row.product_id,
        text: `${row.placement_id === null ? 'A conversation' : 'A reply'} at ${row.venue}, of ${day(row.seen_at)}`,
        at: row.seen_at,
        outside_source: `${what} at ${row.venue}`,
        outside: {
          from: `${what} at ${row.venue}`,
          source: row.url,
          read_at: row.seen_at.toISOString(),
          text: [row.title, row.extract].filter((text) => text !== '').join('\n'),
        },
      };
    });
  },

  async store_review(ctx, ids) {
    const rows = await ctx.trx
      .selectFrom('store_reviews')
      .select(['id', 'product_id', 'store', 'stars', 'title', 'body', 'written_at'])
      .where('org_id', '=', ctx.orgId)
      .where('id', 'in', [...ids])
      .execute();
    return rows.map((row): Evidence => {
      const store = row.store.replaceAll('_', ' ');
      return {
        ...nothing,
        kind: 'store_review',
        id: row.id,
        product_id: row.product_id,
        text: `A review with ${row.stars} ${row.stars === 1 ? 'star' : 'stars'} in ${store}, of ${day(row.written_at)}`,
        at: row.written_at,
        outside_source: `a review in ${store}`,
        outside: {
          from: `a review in ${store}`,
          source: `store review ${row.id}`,
          read_at: row.written_at.toISOString(),
          text: [row.title ?? '', row.body].filter((text) => text !== '').join('\n'),
        },
      };
    });
  },
};

export const evidenceKey = ({ kind, id }: LessonEvidenceRef): string => `${kind}:${id}`;

/** Opens references. One that leads nowhere in this organization is left out. */
export async function readEvidence(
  ctx: ReadContext,
  refs: readonly LessonEvidenceRef[],
): Promise<Map<string, Evidence>> {
  const found = new Map<string, Evidence>();
  for (const [kind, own] of groupBy(refs, (ref) => ref.kind)) {
    for (const one of await readers[kind](ctx, [...new Set(own.map(({ id }) => id))])) {
      found.set(evidenceKey(one), one);
    }
  }
  return found;
}

/** How many separate tasks point the same way, at most. */
const agreeing = (facts: readonly Fact[]): number =>
  Math.max(
    0,
    ...[...groupBy(facts, ({ says }) => says).values()].map(
      (same) => new Set(same.map(({ task }) => task)).size,
    ),
  );

const repeated = (evidence: readonly Evidence[]): number => {
  const decisions = evidence.flatMap(({ decision }) => decision ?? []);
  return Math.max(0, ...[...groupBy(decisions, (one) => one).values()].map(({ length }) => length));
};

const leastText =
  'A lesson needs one insight that is measured or likely, or three facts from separate tasks that point the same way, or the same decision of a person three times.';

/** Refuses what is no evidence, and what is too thin. 16 section 7.2. */
export function refuseThin(evidence: readonly Evidence[]): void {
  const unfit = evidence.find((one) => one.unfit !== null);
  if (unfit !== undefined) {
    throw refuse.invalid(
      'evidence',
      `The ${unfit.kind.replace('_', ' ')} "${unfit.text}" cannot be used: ${unfit.unfit}.`,
    );
  }
  const isEnough =
    evidence.some(({ confidence }) => confidence === 'measured' || confidence === 'likely') ||
    agreeing(evidence.flatMap(({ facts }) => facts)) >= 3 ||
    repeated(evidence) >= 3;
  if (!isEnough) throw refuse.invalid('evidence', leastText);
}

/**
 * The one item of the knowledge base that a lesson is about: what the plan items behind it all rest on, named
 * themselves or by the task of a result, or what the person vetoed. Null: none, or more than one.
 */
export async function itemBehind(
  ctx: ReadContext,
  refs: readonly LessonEvidenceRef[],
): Promise<string | null> {
  const idsOf = (kind: LessonEvidenceKind) => refs.filter((ref) => ref.kind === kind).map(({ id }) => id);
  const { rows } = await sql<{ id: string }>`
    with tasks_behind as (
      select task_id from mechanism_checks where org_id = ${ctx.orgId} and id = any(${idsOf('check')}::uuid[])
      union select task_id from placements where org_id = ${ctx.orgId} and id = any(${idsOf('placement')}::uuid[])
    ), plan_items_behind as (
      select i.knowledge_item_ids from plan_items i where i.org_id = ${ctx.orgId} and (
        i.id = any(${idsOf('plan_item')}::uuid[]) or i.id in (
          select t.plan_item_id from tasks t join tasks_behind b on b.task_id = t.id where t.org_id = ${ctx.orgId}))
    )
    select distinct k.id from (
      select unnest(b.knowledge_item_ids) as id from plan_items_behind b
      union select p.item_id from org_knowledge_prefs p
        where p.org_id = ${ctx.orgId} and p.kind = 'veto' and p.id = any(${idsOf('veto')}::uuid[])
    ) named
    join knowledge_items k on k.id = named.id and k.state <> 'retired' limit 2`.execute(ctx.trx);
  return rows.length === 1 ? (rows[0]?.id ?? null) : null;
}

/** Whose words the evidence holds, in words. Null: nobody's from outside. */
export function outsideSourceOf(evidence: readonly Evidence[]): string | null {
  const sources = [...new Set(evidence.flatMap(({ outside_source }) => outside_source ?? []))];
  return sources.length === 0 ? null : sources.join(', ');
}
