/**
 * Writes a version of one of an organization's layers, and puts one in force: a draft that `instruction.save` made, one
 * that was in force before, or the one that a lesson writes. Chapter 16 section 8, chapter 21 section 25.
 */
import { refuse } from '@superseo/api-contract/ops';
import { type InstructionVersions, json } from '@superseo/db';
import { type Insertable, sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { conflictsIn } from './conflicts.ts';
import { type StoredItem, storedDiff } from './items.ts';
import { findLayer, holdLayer, type LayerRow, productOf } from './layers.ts';
import { type VersionRow, versionRows } from './versions.ts';

export const versionsOf = (ctx: ReadContext, layer: Pick<LayerRow, 'id'>): Promise<VersionRow[]> =>
  versionRows(ctx, sql`v.instruction_id = ${layer.id}::uuid`);

export interface FoundVersion {
  readonly layer: LayerRow;
  /** All of the layer, the newest first. */
  readonly versions: readonly VersionRow[];
  readonly version: VersionRow;
}

/** One version of a layer of the organization, by its id. The platform's own are not theirs to change. */
export async function findVersion(ctx: ReadContext, id: string): Promise<FoundVersion> {
  const found = await ctx.trx
    .selectFrom('instruction_versions')
    .select('instruction_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (found === undefined) throw refuse.notFound('version');
  const layer = await findLayer(ctx, found.instruction_id);
  const versions = await versionsOf(ctx, layer);
  const version = versions.find((one) => one.id === id);
  if (version === undefined) throw refuse.notFound('version');
  return { layer, versions, version };
}

/** The same with the layer held, so that no other version comes into force until the transaction ends. */
export async function holdVersion(ctx: WriteContext, id: string): Promise<FoundVersion> {
  const { layer } = await findVersion(ctx, id);
  await holdLayer(ctx, layer.id);
  return findVersion(ctx, id);
}

export interface NewVersion {
  readonly items: readonly StoredItem[];
  /** The version that it is read against. Null: the layer had none. */
  readonly from: VersionRow | null;
  readonly note: string;
}

/** `versions` are all of the layer, read after `openLayer` or `holdLayer`, so that no other call takes the number. */
async function insertVersion(
  ctx: WriteContext,
  layer: LayerRow,
  versions: readonly VersionRow[],
  { items, from, note }: NewVersion,
  as: Pick<Insertable<InstructionVersions>, 'author_kind' | 'lesson_id' | 'summary' | 'state'> &
    Partial<
      Pick<
        Insertable<InstructionVersions>,
        'made_current_at' | 'made_current_by' | 'made_current_via_login_id'
      >
    >,
): Promise<{ id: string; version: number }> {
  const id = ctx.ids.next();
  const version = Math.max(0, ...versions.map((one) => one.version)) + 1;
  await ctx.trx
    .insertInto('instruction_versions')
    .values({
      id,
      org_id: ctx.orgId,
      instruction_id: layer.id,
      version,
      items: json([...items]),
      diff: json(storedDiff(from, items)),
      conflicts: json(await conflictsIn(ctx, items)),
      note,
      created_by: ctx.who.membership_id,
      created_via_login_id: ctx.who.login_id,
      created_at: ctx.now,
      ...as,
    })
    .execute();
  return { id, version };
}

const callerKind = (ctx: WriteContext) => (ctx.who.login_id === null ? 'person' : 'coding_agent');

/** Inserts the next version as a draft, by the caller. */
export async function insertDraft(
  ctx: WriteContext,
  layer: LayerRow,
  versions: readonly VersionRow[],
  made: NewVersion,
): Promise<{ id: string; version: number }> {
  const written = await insertVersion(ctx, layer, versions, made, {
    state: 'draft',
    author_kind: callerKind(ctx),
  });
  await ctx.created({
    table: 'instruction_versions',
    id: written.id,
    state: 'draft',
    product_id: productOf(layer),
  });
  return written;
}

/** The version that a lesson would make, kept as a draft while it is run on the saved cases. */
export async function insertDraftOfLesson(
  ctx: WriteContext,
  layer: LayerRow,
  versions: readonly VersionRow[],
  { lesson_id, ...made }: OfLesson,
): Promise<{ id: string; version: number }> {
  const written = await insertVersion(ctx, layer, versions, made, {
    state: 'draft',
    author_kind: 'lesson',
    lesson_id,
    summary: currentOf(versions)?.summary ?? '',
  });
  await ctx.created({
    table: 'instruction_versions',
    id: written.id,
    state: 'draft',
    product_id: productOf(layer),
  });
  return written;
}

const pointAt = (ctx: WriteContext, layer: LayerRow, id: string) =>
  ctx.trx
    .updateTable('instructions')
    .set({ current_version_id: id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', layer.id)
    .execute();

export const currentOf = (versions: readonly VersionRow[]): VersionRow | null =>
  versions.find(({ state }) => state === 'current') ?? null;

/** Takes the version in force out of it. One at a time is current, so this goes before the next one. */
async function supersede(ctx: WriteContext, versions: readonly VersionRow[]): Promise<void> {
  const current = currentOf(versions);
  if (current === null) return;
  await ctx.transition({
    table: 'instruction_versions',
    id: current.id,
    from: ['current'],
    to: 'superseded',
  });
}

/**
 * Makes a version that is there the one that runs which start now read. Runs under way finish on the one they began
 * with: a run keeps the ids of its versions.
 */
export async function putInForce(
  ctx: WriteContext,
  layer: LayerRow,
  versions: readonly VersionRow[],
  next: VersionRow,
): Promise<void> {
  await supersede(ctx, versions);
  await ctx.transition({
    table: 'instruction_versions',
    id: next.id,
    from: [next.state],
    to: 'current',
    // The locked layers and the rulebook may say something else than when it was written.
    set: { conflicts: json(await conflictsIn(ctx, next.items)) },
  });
  await pointAt(ctx, layer, next.id);
}

interface OfLesson extends NewVersion {
  readonly lesson_id: string;
}

/** Writes a version that is in force from its first moment, which only a lesson has. */
async function insertInForce(
  ctx: WriteContext,
  layer: LayerRow,
  versions: readonly VersionRow[],
  { lesson_id, ...made }: OfLesson,
  author_kind: 'lesson' | 'person' | 'coding_agent',
): Promise<{ id: string; version: number }> {
  await supersede(ctx, versions);
  const written = await insertVersion(ctx, layer, versions, made, {
    state: 'current',
    author_kind,
    lesson_id,
    summary: currentOf(versions)?.summary ?? '',
    made_current_at: ctx.now,
    made_current_by: ctx.who.membership_id,
    made_current_via_login_id: ctx.who.login_id,
  });
  await pointAt(ctx, layer, written.id);
  return written;
}

/** The version with the change of a lesson. */
export async function insertOfLesson(
  ctx: WriteContext,
  layer: LayerRow,
  versions: readonly VersionRow[],
  made: OfLesson,
): Promise<{ id: string; version: number }> {
  const written = await insertInForce(ctx, layer, versions, made, 'lesson');
  await ctx.created({
    table: 'instruction_versions',
    id: written.id,
    state: 'current',
    product_id: productOf(layer),
  });
  return written;
}

/**
 * The version without it, by whoever took the lesson out. The machine names no start for it: chapter 21 section 25
 * has it as a rule of the record, and the lesson's own event tells of it.
 */
export const insertWithoutLesson = (
  ctx: WriteContext,
  layer: LayerRow,
  versions: readonly VersionRow[],
  made: OfLesson,
): Promise<{ id: string; version: number }> => insertInForce(ctx, layer, versions, made, callerKind(ctx));

/** A draft that nobody tested yet is changed in place by whoever wrote it. A lesson's is decided with the lesson. */
export const mayChangeInPlace = (ctx: WriteContext, draft: VersionRow): boolean =>
  draft.author_kind !== 'lesson' &&
  draft.test_result === null &&
  draft.created_by === ctx.who.membership_id &&
  draft.created_via_login_id === ctx.who.login_id;

export async function rewriteDraft(
  ctx: WriteContext,
  draft: VersionRow,
  { items, from, note }: NewVersion,
): Promise<void> {
  await ctx.trx
    .updateTable('instruction_versions')
    .set({
      items: json([...items]),
      diff: json(storedDiff(from, items)),
      note,
      conflicts: json(await conflictsIn(ctx, items)),
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', draft.id)
    .where('state', '=', 'draft')
    .execute();
}
