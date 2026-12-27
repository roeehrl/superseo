/** Versions of the layers that the main app shows: who wrote each, and what it changed. Chapter 18b section 2.4. */
import type { InstructionVersionState } from '@superseo/api-contract/manifest/machines/instruction_version';
import type { LessonState } from '@superseo/api-contract/manifest/machines/lesson';
import type { OutputOf, Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/instruction';
import { type InstructionItem, instructionTestSchema } from '@superseo/api-contract/ops/main/instruction';
import { type RawBuilder, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { fromVersionOf, itemsOf, type StoredItem, showDifference, showItem, tokensOfItems } from './items.ts';
import { belongsTo, entryOf, type LayerRow, subjectOf } from './layers.ts';

type Answers = (typeof contracts)['operations'];
export type ShownVersion = Wire<OutputOf<Answers['instruction.save']>>;
export type ShownLayer = Wire<OutputOf<Answers['instruction.list']>>['items'][number];
type Author = ShownVersion['author'];

export interface VersionRow {
  readonly id: string;
  readonly org_id: string | null;
  readonly instruction_id: string;
  readonly version: number;
  readonly state: InstructionVersionState;
  readonly items: readonly StoredItem[];
  readonly summary: string;
  readonly note: string;
  readonly diff: unknown;
  readonly author_kind: string;
  readonly created_by: string | null;
  readonly created_via_login_id: string | null;
  readonly conflicts: unknown;
  readonly test_result: unknown;
  readonly tested_at: Date | null;
  readonly created_at: Date;
  readonly made_current_at: Date | null;
  readonly made_current_by: string | null;
  readonly made_current_via_login_id: string | null;
  readonly lesson_id: string | null;
  readonly lesson_statement: string | null;
  readonly lesson_state: LessonState | null;
  readonly lesson_defaulted_at: Date | null;
}

/** Versions that a condition on `v` holds. A draft of the platform's is not the organization's to see. */
export async function versionRows(
  ctx: ReadContext,
  where: RawBuilder<unknown>,
  rest: RawBuilder<unknown> = sql``,
): Promise<VersionRow[]> {
  const { rows } = await sql<VersionRow>`
    select v.id, v.org_id, v.instruction_id, v.version, v.state, v.items, v.summary, v.note, v.diff, v.author_kind,
      v.created_by, v.created_via_login_id, v.conflicts, v.test_result, v.tested_at, v.created_at,
      v.made_current_at, v.made_current_by, v.made_current_via_login_id, v.lesson_id,
      l.statement as lesson_statement, l.state as lesson_state, l.defaulted_at as lesson_defaulted_at
    from instruction_versions v
    left join org_lessons l on l.org_id = v.org_id and l.id = v.lesson_id
    where (v.org_id = ${ctx.orgId} or (v.org_id is null and v.made_current_at is not null)) and ${where}
    order by v.version desc, v.id ${rest}`.execute(ctx.trx);
  return rows.map((row) => ({ ...row, items: itemsOf(row.items) }));
}

const writerRef = (row: VersionRow): ActorRef => ({ by: row.created_by, via: row.created_via_login_id });
const currentRef = (row: VersionRow): ActorRef => ({
  by: row.made_current_by,
  via: row.made_current_via_login_id,
});
export const namesFor = (ctx: ReadContext, rows: readonly VersionRow[]) =>
  actorsOf(
    ctx,
    rows.flatMap((row) => (row.org_id === null ? [] : [writerRef(row), currentRef(row)])),
  );
type Named = Awaited<ReturnType<typeof namesFor>>;

const authorKinds: Readonly<Record<string, Author['kind']>> = {
  person: 'person',
  coding_agent: 'coding_agent',
  lesson: 'lesson',
  platform_admin: 'platform',
};
const kindOf = (row: Pick<VersionRow, 'author_kind'>): Author['kind'] =>
  authorKinds[row.author_kind] ?? 'platform';
/** Who a rule is from that says nothing of itself. */
export const writerOf = (row: Pick<VersionRow, 'author_kind'>): InstructionItem['from'] => kindOf(row);

/** Nobody on the platform's team is named to an organization. */
export const authorOf = (row: VersionRow, named: Named): Author => ({
  kind: kindOf(row),
  actor: row.org_id === null ? null : named(writerRef(row)),
  lesson:
    row.lesson_id === null || row.lesson_state === null
      ? null
      : {
          id: row.lesson_id,
          statement: row.lesson_statement ?? '',
          state: row.lesson_state,
          defaulted_at: row.lesson_defaulted_at,
        },
});

const conflictSchema = z.object({ item_id: z.string(), against: z.enum(['safety_layers', 'rulebook']) });

/** The rules that stand against a locked layer or the rulebook, with what each says. */
export function conflictsOf(row: Pick<VersionRow, 'conflicts' | 'items'>) {
  return z
    .array(z.unknown())
    .parse(row.conflicts)
    .flatMap((stored) => {
      const conflict = conflictSchema.safeParse(stored).data;
      const item = row.items.find(({ id }) => id === conflict?.item_id);
      return conflict === undefined || item === undefined ? [] : [{ ...conflict, text: item.text }];
    });
}

export const testOf = (row: Pick<VersionRow, 'test_result'>) =>
  row.test_result === null ? null : instructionTestSchema.parse(row.test_result);

/** The version that this one is read against: the one it started from, or the last that was current before it. */
export function comparedWith(row: VersionRow, versions: readonly VersionRow[]): VersionRow | null {
  const from = fromVersionOf(row.diff);
  if (from === null) return null;
  return (
    versions.find(({ version }) => version === from) ??
    versions.find((one) => one.version < row.version && one.made_current_at !== null) ??
    null
  );
}

/** `versions` are all of the layer, the newest first. `rows` are those that are shown. */
export async function showVersions(
  ctx: ReadContext,
  layer: LayerRow,
  rows: readonly VersionRow[],
  versions: readonly VersionRow[],
): Promise<ShownVersion[]> {
  const named = await namesFor(ctx, rows);
  return rows.map((row): ShownVersion => {
    const writer = writerOf(row);
    return {
      id: row.id,
      instruction_id: row.instruction_id,
      subject: subjectOf(layer),
      version: row.version,
      state: row.state,
      author: authorOf(row, named),
      note: row.note,
      items: row.items.map((item) => showItem(item, writer)),
      diff: showDifference(comparedWith(row, versions), row.items, writer),
      conflicts: conflictsOf(row),
      tokens: tokensOfItems(row.items),
      created_at: row.created_at,
      made_current_at: row.made_current_at,
      made_current_by: row.org_id === null ? null : named(currentRef(row)),
      test: testOf(row),
    };
  });
}

/** One version, for the answer of an operation that made or changed it. */
export async function showVersion(ctx: ReadContext, layer: LayerRow, id: string): Promise<ShownVersion> {
  const versions = await versionRows(ctx, sql`v.instruction_id = ${layer.id}::uuid`);
  const [shown] = await showVersions(
    ctx,
    layer,
    versions.filter((one) => one.id === id),
    versions,
  );
  if (shown === undefined) throw new Error('A version that was just written is not there');
  return shown;
}

/** Stored layers with the version in force and the numbers of the drafts. */
export async function showLayers(ctx: ReadContext, rows: readonly LayerRow[]): Promise<ShownLayer[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const versions = await versionRows(
    ctx,
    sql`v.instruction_id = any(${ids}::uuid[]) and v.state in ('current', 'draft')`,
  );
  const named = await namesFor(ctx, versions);
  return rows.map((row): ShownLayer => {
    const own = versions.filter(({ instruction_id }) => instruction_id === row.id);
    const current = own.find(({ id }) => id === row.current_version_id);
    const entry = entryOf(row);
    return {
      layer: entry.number,
      name: entry.name,
      holds: entry.holds,
      subject: subjectOf(row),
      is_platform: row.org_id === null,
      locked: row.locked,
      saved_by_role: row.org_id === null ? null : row.layer === 'organization' ? 'admin' : 'member',
      instruction_id: row.id,
      ...belongsTo(row),
      current:
        current === undefined
          ? null
          : {
              id: current.id,
              version: current.version,
              items: current.items.length,
              tokens: tokensOfItems(current.items),
              author: authorOf(current, named),
              since: current.made_current_at,
            },
      summary: current === undefined || current.summary === '' ? null : current.summary,
      // That of a lesson is decided in the ledger, and nobody writes on in it.
      drafts: own
        .filter(({ state, author_kind }) => state === 'draft' && author_kind !== 'lesson')
        .map(({ version }) => version),
    };
  });
}

/** A layer that nobody has written yet: what it is for, and an empty editor. */
export function emptyLayer(
  layer: 'organization' | 'product' | 'campaign' | 'role',
  whose: Partial<Pick<ShownLayer, 'product' | 'campaign' | 'agent'>> = {},
): ShownLayer {
  const entry = entryOf({ layer, locked: false });
  return {
    layer: entry.number,
    name: entry.name,
    holds: entry.holds,
    subject: null,
    is_platform: false,
    locked: false,
    saved_by_role: layer === 'organization' ? 'admin' : 'member',
    instruction_id: null,
    product: null,
    campaign: null,
    agent: null,
    ...whose,
    current: null,
    summary: null,
    drafts: [],
  };
}
