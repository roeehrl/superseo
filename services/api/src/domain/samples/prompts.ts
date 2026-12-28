/** Prompts: adding one, retiring one, and how often each names the product. Chapter 10 sections 5.1 and 7. */
import { answerEngines, answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { MainData, MainInput, Wire } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import { detectInstructions } from '@superseo/guardrails/outside';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { checkRoom } from '../controls/limits.ts';
import { type Cost, readPrices, roundCost } from './cost.ts';
import { engineName, enginePlace } from './engines.ts';
import {
  findProduct,
  openNext,
  type Product,
  type PromptRow,
  productToChange,
  readVersions,
  type SetRow,
  type ShownSetting,
  settingOf,
  type Versions,
  writeSet,
} from './set.ts';
import { showChanged, showPrompts } from './show.ts';
import {
  counted,
  isPooled,
  lastDayOf,
  namesAreRead,
  pooledShare,
  type Rounds,
  readCells,
  roundsOf,
  shareOf,
  showWindow,
  windowAsked,
} from './window.ts';

type Added = Wire<MainData<'sample.prompt_add'>>;
type Got = MainData<'sample.prompt_get'>;
type Listed = MainData<'sample.prompt_list'>;
type ListedPrompt = Listed['items'][number];
type NamedCount = Got['named'][number];

const pooledEngines = answerEngines.filter((one) => one.in_pooled_figure).map(({ key }) => key);

export async function findPrompt(ctx: ReadContext, id: string, lock = false): Promise<PromptRow> {
  let query = ctx.trx.selectFrom('prompts').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const prompt = await query.executeTakeFirst();
  if (prompt === undefined) throw refuse.notFound('prompt');
  ctx.inScope(prompt.product_id);
  return prompt;
}

/** One case, one Unicode form, and one space between words. */
const plain = (text: string): string => text.normalize('NFKC').toLowerCase().replaceAll(/\s+/gu, ' ').trim();
const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The name stands in the text as words of its own. */
const holds = (text: string, name: string): boolean => {
  const wanted = plain(name);
  if (wanted.length < 2) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped(wanted)}(?![\\p{L}\\p{N}])`, 'u').test(plain(text));
};

const address = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/u;

/**
 * A prompt is typed into an outside service, so it holds nothing that tells who a person or a customer is, and
 * no order to an assistant. A person's name is known from the organization's members and from its leads. A single
 * word is also a common one, such as Will or Grace, so only a name in full is held against a text.
 */
async function assertMayBeTyped(
  ctx: ReadContext,
  product: Product,
  { text, kind }: Pick<MainInput<'sample.prompt_add'>, 'text' | 'kind'>,
): Promise<void> {
  if (/[\r\n]/.test(text)) throw refuse.invalid('text', 'Give one question on one line.');
  if (address.test(text)) throw refuse.invalid('text', 'It holds an email address. Leave it out.');
  const words = plain(text);
  const { rows: people } = await sql<{ name: string }>`
    select name from app.people_of_org() where position(' ' in btrim(name)) > 0
      and position(lower(btrim(name)) in ${words}) > 0
    union select p.name from lead_people p where p.org_id = ${ctx.orgId}
      and position(' ' in btrim(p.name)) > 0 and position(lower(btrim(p.name)) in ${words}) > 0`.execute(
    ctx.trx,
  );
  if (people.some(({ name }) => holds(text, name))) {
    throw refuse.invalid('text', "It holds a person's name. Ask it without the name.");
  }
  const { rows: customers } = await sql<{ name: string }>`
    select name from leads where org_id = ${ctx.orgId} and stage = 'won'
      and (position(lower(name) in ${words}) > 0 or position(lower(domain::text) in ${words}) > 0)
    union select domain::text from leads where org_id = ${ctx.orgId} and stage = 'won' and domain is not null
      and position(lower(domain::text) in ${words}) > 0`.execute(ctx.trx);
  if (customers.some(({ name }) => holds(text, name))) {
    throw refuse.invalid('text', "It holds a customer's name. Ask it without the name.");
  }
  if (detectInstructions(text).marked) {
    throw refuse.invalid('text', 'It reads as an order to an assistant. Ask what a person would ask.');
  }
  if (kind === 'brand') return;
  const { rows: own } = await sql<{ name: string }>`
    select spelling as name from name_rules where org_id = ${ctx.orgId} and kind = 'own_name'
      and (product_id is null or product_id = ${product.id})`.execute(ctx.trx);
  if ([product.name, ...own.map(({ name }) => name)].some((name) => holds(text, name))) {
    throw refuse.invalid(
      'text',
      'It names the product, so it would measure nothing. Leave the name out, or give it the kind brand.',
    );
  }
}

async function countKind(ctx: ReadContext, set: SetRow, kind: string): Promise<number> {
  if (set.prompt_ids.length === 0) return 0;
  const { count } = await ctx.trx
    .selectFrom('prompts')
    .select(({ fn }) => fn.countAll<string>().as('count'))
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', set.prompt_ids)
    .where('kind', '=', kind)
    .executeTakeFirstOrThrow();
  return Number(count);
}

/** The prompts that any set of the product still asks, each once, however many settings it has. */
async function countAsked(ctx: ReadContext, productId: string): Promise<number> {
  const { count } = await ctx.trx
    .selectFrom('prompts')
    .select(({ fn }) => fn.countAll<string>().as('count'))
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('state', '!=', 'retired')
    .executeTakeFirstOrThrow();
  return Number(count);
}

async function showWith(ctx: ReadContext, prompt: PromptRow, setting: ShownSetting) {
  const versions = await readVersions(ctx, prompt.product_id, setting);
  const [shown] = await showPrompts(ctx, [prompt], versions);
  if (shown === undefined) throw refuse.notFound('prompt');
  return shown;
}

/** `sample.prompt_add` */
export async function addPrompt(ctx: WriteContext, input: MainInput<'sample.prompt_add'>): Promise<Added> {
  const product = await productToChange(ctx, input.product_id);
  const text = input.text.normalize('NFC').replaceAll(/[^\S\r\n]+/gu, ' ');
  await assertMayBeTyped(ctx, product, { text, kind: input.kind });
  const open = await openNext(ctx, product.id, input.setting);
  const { set } = open;
  if (input.kind === 'brand' && (await countKind(ctx, set, 'brand')) >= answerSampling.brand_prompts_max) {
    throw refuse.limit(
      `A set has at most ${answerSampling.brand_prompts_max} prompts that name the product. Retire one first.`,
    );
  }
  const { rows } = await sql<{ id: string }>`
    select id from prompts where org_id = ${ctx.orgId} and product_id = ${product.id} and state <> 'retired'
      and lower(text) = lower(${text})`.execute(ctx.trx);
  const known = rows[0]?.id;
  if (known !== undefined && set.prompt_ids.includes(known)) {
    throw refuse.invalid('text', 'The set has this prompt already.');
  }
  let prompt: PromptRow;
  // The same wording is asked in another country or language. It is one prompt, with its one history.
  if (known !== undefined) prompt = await findPrompt(ctx, known);
  else {
    if ((await countAsked(ctx, product.id)) >= answerSampling.prompts_per_product_max) {
      throw refuse.limit(
        `A product has at most ${answerSampling.prompts_per_product_max} prompts. Retire one first.`,
      );
    }
    await checkRoom(ctx, 'tracked_prompts');
    prompt = await ctx.trx
      .insertInto('prompts')
      .values({
        org_id: ctx.orgId,
        product_id: product.id,
        text,
        need: input.need,
        kind: input.kind,
        origin: input.origin ?? 'person',
        origin_ref: input.origin_ref ?? null,
        added_by: ctx.who.membership_id,
        added_via_login_id: ctx.who.login_id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }
  const changed = await writeSet(ctx, set, { prompt_ids: [...set.prompt_ids, prompt.id] });
  ctx.record({ kind: 'prompt', id: prompt.id, name: prompt.text, product_id: product.id });
  return {
    prompt: await showWith(ctx, prompt, settingOf(changed)),
    next: await showChanged(ctx, { ...open, set: changed }),
  };
}

/** The setting that a prompt is asked in: of the newest version that has it, or else of the product. */
export async function settingFor(ctx: ReadContext, prompt: PromptRow): Promise<ShownSetting | undefined> {
  const set = await ctx.trx
    .selectFrom('prompt_sets')
    .select('setting')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', prompt.product_id)
    .where(sql<boolean>`${prompt.id}::uuid = any(prompt_ids)`)
    .orderBy(sql`state <> 'released'`)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  return set === undefined ? undefined : settingOf(set);
}

/** `sample.prompt_retire`: it leaves the next version. The one that runs asks it until then. */
export async function retirePrompt(ctx: WriteContext, id: string): Promise<Added> {
  const prompt = await findPrompt(ctx, id);
  await productToChange(ctx, prompt.product_id);
  if (prompt.state === 'retired') {
    throw refuse.state('retired', 'It is asked no more. Its answers stay.', 'sample.prompt_get');
  }
  const setting = await settingFor(ctx, prompt);
  const open = await openNext(ctx, prompt.product_id, setting);
  const changed = await writeSet(ctx, open.set, {
    prompt_ids: open.set.prompt_ids.filter((one) => one !== prompt.id),
  });
  // A wording can be asked in more than one country. It is retired when the last set lets it go.
  const elsewhere = await ctx.trx
    .selectFrom('prompt_sets')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', prompt.product_id)
    .where('state', '!=', 'retired')
    .where(
      sql<boolean>`setting <> (select setting from prompt_sets where org_id = ${ctx.orgId} and id = ${changed.id})`,
    )
    .where(sql<boolean>`${prompt.id}::uuid = any(prompt_ids)`)
    .limit(1)
    .executeTakeFirst();
  if (elsewhere === undefined) {
    await ctx.transition({ table: 'prompts', id: prompt.id, from: ['pilot', 'active'], to: 'retired' });
  }
  ctx.record({ kind: 'prompt', id: prompt.id, name: prompt.text, product_id: prompt.product_id });
  return {
    prompt: await showWith(ctx, await findPrompt(ctx, id), settingOf(changed)),
    next: await showChanged(ctx, { ...open, set: changed }),
  };
}

/** Who is named in the answers that count. For each prompt, the most named first. */
async function namesOf(
  ctx: ReadContext,
  productId: string,
  setting: ShownSetting | null,
  rounds: Rounds,
  engine: string | null,
): Promise<Map<string, NamedCount[]>> {
  const found = new Map<string, NamedCount[]>();
  if (rounds.ids.length === 0) return found;
  const { rows } = await sql<NamedCount & { prompt_id: string }>`
    with counted as (${counted(ctx.orgId, productId, rounds, setting?.country ?? null, setting?.place ?? null)})
    select c.prompt_id, p.id as named_product_id, p.name, p.is_ours, count(*)::integer as named,
      count(*) filter (where m."order" = 1)::integer as named_first
    from counted c join answer_mentions m on m.org_id = c.org_id and m.sample_id = c.id
      join named_products p on p.org_id = m.org_id and p.id = m.named_product_id
    where c.state = 'ok' and c.named is not null and c.interface = 'consumer'
      and case when ${engine}::text is null then c.engine = any(${pooledEngines}::text[]) else c.engine = ${engine} end
    group by c.prompt_id, p.id, p.name, p.is_ours order by named desc, named_first desc, p.name`.execute(
    ctx.trx,
  );
  for (const { prompt_id, ...named } of rows) {
    found.set(prompt_id, [...(found.get(prompt_id) ?? []), named]);
  }
  return found;
}

interface RunRow {
  readonly id: string;
  readonly prompt_id: string;
  readonly engine: string;
  readonly interface: 'consumer' | 'api';
  readonly round_id: string;
  readonly run_no: number;
  readonly asked_at: Date | null;
  readonly state: Got['engines'][number]['runs'][number]['state'];
  readonly failed_reason: string | null;
  readonly searched: 'yes' | 'no' | 'unknown' | null;
  readonly named: boolean | null;
  readonly named_first: boolean | null;
}

async function squaresOf(
  ctx: ReadContext,
  productId: string,
  setting: ShownSetting | null,
  rounds: Rounds,
  promptIds: readonly string[],
): Promise<Map<string, ListedPrompt['runs']>> {
  const found = new Map<string, ListedPrompt['runs']>();
  if (rounds.ids.length === 0 || promptIds.length === 0) return found;
  const { rows } = await sql<RunRow>`
    with counted as (${counted(ctx.orgId, productId, rounds, setting?.country ?? null, setting?.place ?? null)})
    select c.id, c.prompt_id, c.engine, c.interface, c.state, c.named, c.named_first from counted c
    join sample_rounds r on r.org_id = c.org_id and r.id = c.round_id
    where c.state in ('ok', 'failed') and c.prompt_id = any(${[...promptIds]}::uuid[])
    order by r.opens_at, c.run_no, c.id`.execute(ctx.trx);
  for (const row of rows.sort((a, b) => enginePlace(a.engine) - enginePlace(b.engine))) {
    const state =
      row.state === 'failed'
        ? ('failed' as const)
        : row.named === null
          ? ('not_read' as const)
          : !row.named
            ? ('absent' as const)
            : row.named_first
              ? ('named_first' as const)
              : ('named' as const);
    const one = { sample_id: row.id, engine: row.engine, interface: row.interface, state };
    found.set(row.prompt_id, [...(found.get(row.prompt_id) ?? []), one]);
  }
  return found;
}

export const cursorOf = (at: number): string => Buffer.from(JSON.stringify({ at })).toString('base64url');
export function placeOf(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  try {
    const { at } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { at: unknown };
    if (Number.isSafeInteger(at) && (at as number) >= 0) return at as number;
  } catch {
    // It is refused below, with every other cursor that is not ours.
  }
  throw refuse.invalid('cursor', 'Give next_cursor of the page before, as it came.');
}

type Sorts = Pick<ListedPrompt, 'share' | 'others_only' | 'text' | 'added_at'>;
const sorts: Readonly<Record<string, (a: Sorts, b: Sorts) => number>> = {
  // What there is to gain: the answers that name somebody else and not us.
  most_to_gain: (a, b) => b.others_only - a.others_only || (a.share.value ?? 2) - (b.share.value ?? 2),
  share: (a, b) => (b.share.value ?? -1) - (a.share.value ?? -1) || b.share.named - a.share.named,
  newest: (a, b) => b.added_at.localeCompare(a.added_at),
  text: () => 0,
};

/** The prompts that a filter leaves, whatever the window says of them. */
async function promptsLike(
  ctx: ReadContext,
  input: MainInput<'sample.prompt_list'>,
  productIds: readonly string[],
) {
  if (productIds.length === 0) return [];
  let query = ctx.trx
    .selectFrom('prompts')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', 'in', [...productIds]);
  if (input.state !== undefined) query = query.where('state', '=', input.state);
  if (input.kind !== undefined) query = query.where('kind', '=', input.kind);
  if (input.origin !== undefined) query = query.where('origin', '=', input.origin);
  if (input.search !== undefined) {
    const words = `%${input.search.replaceAll(/[\\%_]/g, '\\$&')}%`;
    query = query.where((eb) => eb.or([eb('text', 'ilike', words), eb('need', 'ilike', words)]));
  }
  return query.execute();
}

/**
 * A prompt that was retired is still asked until the version without it is released, so it is in the list until then.
 * A setting has the prompts of its own set: those that run and those that would next, or of the last version that ran.
 * One that it let go is found by its state.
 */
function isListed(
  prompt: PromptRow,
  { all, released, next, latest }: Versions,
  { state, setting }: MainInput<'sample.prompt_list'>,
): boolean {
  const runs = released?.prompt_ids.includes(prompt.id) === true;
  if (state === undefined && prompt.state === 'retired' && !runs) return false;
  if (setting === undefined) return true;
  const sets = state === 'retired' ? all : [released, next, latest];
  return sets.some((set) => set?.prompt_ids.includes(prompt.id) === true);
}

/** `sample.prompt_list`. A product has at most 120 prompts, so the order is made here, after their shares. */
export async function listPrompts(ctx: ReadContext, input: MainInput<'sample.prompt_list'>): Promise<Listed> {
  const limit = input.limit ?? 50;
  const productId = input.product_id ?? ctx.productId;
  if (input.product_id !== undefined) await findProduct(ctx, input.product_id);
  const products =
    productId !== null
      ? [productId]
      : (
          await ctx.trx
            .selectFrom('products')
            .select('id')
            .where('org_id', '=', ctx.orgId)
            .orderBy('id')
            .execute()
        ).map(({ id }) => id);
  const prompts = await promptsLike(ctx, input, products);
  const all: (Omit<ListedPrompt, 'runs'> & { rounds: Rounds; setting: ShownSetting | null })[] = [];
  const windows: Rounds[] = [];
  let lastDay: string | null = null;
  for (const id of new Set(productId === null ? prompts.map((prompt) => prompt.product_id) : products)) {
    const versions = await readVersions(ctx, id, input.setting);
    const { now, before } = await roundsOf(ctx, id, versions.setting, windowAsked(input.window));
    windows.push(now);
    const own = prompts.filter((prompt) => prompt.product_id === id && isListed(prompt, versions, input));
    const cells = await readCells(ctx, id, versions.setting, now);
    const old = await readCells(ctx, id, versions.setting, before);
    const names = await namesOf(ctx, id, versions.setting, now, input.engine ?? null);
    const seen = lastDayOf(cells);
    if (seen !== null && (lastDay === null || seen > lastDay)) lastDay = seen;
    for (const prompt of await showPrompts(ctx, own, versions)) {
      const of = (some: typeof cells) => some.filter((cell) => cell.prompt_id === prompt.id);
      const read = (some: typeof cells) =>
        input.engine === undefined
          ? pooledShare(of(some))
          : shareOf(of(some).filter(({ engine, by }) => engine === input.engine && by === 'consumer'));
      all.push({
        ...prompt,
        share: read(cells),
        previous: read(old),
        others_only: of(cells)
          .filter((cell) =>
            input.engine === undefined
              ? isPooled(cell)
              : cell.engine === input.engine && cell.by === 'consumer',
          )
          .reduce((sum, cell) => sum + cell.others_only, 0),
        others: (names.get(prompt.id) ?? []).filter(({ is_ours }) => !is_ours).slice(0, 3),
        rounds: now,
        setting: versions.setting,
      });
    }
  }
  const order = sorts[input.sort ?? 'most_to_gain'];
  all.sort((a, b) => order?.(a, b) || a.text.localeCompare(b.text) || a.id.localeCompare(b.id));
  const start = placeOf(input.cursor);
  const shown = all.slice(start, start + limit);
  const runs = new Map<string, ListedPrompt['runs']>();
  for (const id of new Set(shown.map((prompt) => prompt.product_id))) {
    const own = shown.filter((prompt) => prompt.product_id === id);
    const [first] = own;
    if (first === undefined) continue;
    const squares = await squaresOf(
      ctx,
      id,
      first.setting,
      first.rounds,
      own.map((prompt) => prompt.id),
    );
    for (const [prompt, some] of squares) runs.set(prompt, some);
  }
  const days = (some: (string | null)[]) => some.filter((one) => one !== null).sort();
  return {
    items: shown.map(({ rounds: _rounds, setting: _setting, ...prompt }) => ({
      ...prompt,
      runs: (runs.get(prompt.id) ?? []).filter(
        ({ engine }) => input.engine === undefined || engine === input.engine,
      ),
    })),
    next_cursor: start + limit < all.length ? cursorOf(start + limit) : null,
    total: all.length,
    window: showWindow(
      {
        ids: windows.flatMap(({ ids }) => ids),
        from: days(windows.map(({ from }) => from))[0] ?? null,
        to: days(windows.map(({ to }) => to)).at(-1) ?? null,
      },
      lastDay,
    ),
  };
}

/** The runs of one prompt, with those of the extra rounds that opened in the time of the window. */
async function runsOf(ctx: ReadContext, prompt: PromptRow, setting: ShownSetting | null, rounds: Rounds) {
  const { rows } = await sql<RunRow & { is_extra: boolean }>`
    select s.id, s.engine, s.interface, s.round_id, s.run_no, s.asked_at, s.state, s.failed_reason, s.searched,
      s.named, s.named_first, r.trigger = 'person' as is_extra
    from samples s join sample_rounds r on r.org_id = s.org_id and r.id = s.round_id
      join prompt_sets p on p.org_id = r.org_id and p.id = r.prompt_set_id
    where s.org_id = ${ctx.orgId} and s.prompt_id = ${prompt.id} and s.kind = 'ai_answer'
      and (r.id = any(${[...rounds.ids]}::uuid[]) or (r.trigger = 'person'
        and p.setting->>'country' is not distinct from ${setting?.country ?? null}::text
        and p.setting->>'language' is not distinct from ${setting?.language ?? null}::text
        and (${rounds.from}::date is null or (r.opens_at at time zone 'UTC')::date >= ${rounds.from}::date)
        and (${rounds.to}::date is null or ${rounds.isNewest} or (r.opens_at at time zone 'UTC')::date <= ${rounds.to}::date)))
    order by r.trigger desc, r.opens_at, s.run_no, s.id`.execute(ctx.trx);
  const names = await namesIn(
    ctx,
    rows.map(({ id }) => id),
  );
  return rows.map(({ id, asked_at, engine, interface: by, prompt_id: _prompt, ...row }) => ({
    engine,
    by,
    run: { sample_id: id, ...row, asked_at: asked_at?.toISOString() ?? null, names: names.get(id) ?? [] },
  }));
}

/** The products of each answer, in the order in which it names them. */
export async function namesIn(ctx: ReadContext, sampleIds: readonly string[]) {
  const found = new Map<string, { named_product_id: string; name: string; is_ours: boolean }[]>();
  if (sampleIds.length === 0) return found;
  const rows = await ctx.trx
    .selectFrom('answer_mentions as mention')
    .innerJoin('named_products as product', (join) =>
      join
        .onRef('product.id', '=', 'mention.named_product_id')
        .onRef('product.org_id', '=', 'mention.org_id'),
    )
    .select(['mention.sample_id', 'product.id as named_product_id', 'product.name', 'product.is_ours'])
    .where('mention.org_id', '=', ctx.orgId)
    .where('mention.sample_id', 'in', [...sampleIds])
    .orderBy('mention.order')
    .execute();
  for (const { sample_id, ...name } of rows) found.set(sample_id, [...(found.get(sample_id) ?? []), name]);
  return found;
}

/** `sample.prompt_get` */
export async function getPrompt(ctx: ReadContext, input: MainInput<'sample.prompt_get'>): Promise<Got> {
  const prompt = await findPrompt(ctx, input.prompt_id);
  await findProduct(ctx, prompt.product_id);
  ctx.show({ prompt: prompt.id });
  const setting = await settingFor(ctx, prompt);
  const versions = await readVersions(ctx, prompt.product_id, setting);
  const { now, before } = await roundsOf(ctx, prompt.product_id, versions.setting, windowAsked(input.window));
  const cells = await readCells(ctx, prompt.product_id, versions.setting, now, prompt.id);
  const old = await readCells(ctx, prompt.product_id, versions.setting, before, prompt.id);
  const runs = await runsOf(ctx, prompt, versions.setting, now);
  const kept = await countedRuns(ctx, prompt, versions.setting, now);
  const lists = kept
    .filter(({ names_are_read }) => names_are_read)
    .map(({ id }) => runs.find(({ run }) => run.sample_id === id)?.run.names ?? []);
  const keys = new Map<string, { engine: string; by: 'consumer' | 'api' }>();
  for (const { engine, by } of [...cells, ...runs]) keys.set(`${engine} ${by}`, { engine, by });
  const [shown] = await showPrompts(ctx, [prompt], versions);
  if (shown === undefined) throw refuse.notFound('prompt');
  const rerun = await rerunCost(ctx, prompt, versions);
  return {
    prompt: shown,
    window: showWindow(now, lastDayOf(cells)),
    share: pooledShare(cells),
    previous: pooledShare(old),
    engines: [...keys.values()]
      .sort((a, b) => enginePlace(a.engine) - enginePlace(b.engine) || b.by.localeCompare(a.by))
      .map(({ engine, by }) => {
        const own = cells.filter((cell) => cell.engine === engine && cell.by === by);
        return {
          engine,
          name: engineName(engine),
          interface: by,
          pooled: isPooled({ engine, by }),
          ...shareOf(own),
          searched: own.reduce((sum, cell) => sum + cell.searched, 0),
          new_model_since: own[0]?.new_model_since ?? null,
          runs: runs.filter((one) => one.engine === engine && one.by === by).map(({ run }) => run),
        };
      }),
    named: (await namesOf(ctx, prompt.product_id, versions.setting, now, null)).get(prompt.id) ?? [],
    distinct_lists: new Set(lists.map((names) => names.map((one) => one.named_product_id).join())).size,
    no_product: lists.filter((names) => names.length === 0).length,
    from_memory: kept.filter(({ searched }) => searched === 'no').length,
    rerun_cost_micros: rerun.micros,
    rerun_cost_is_whole: rerun.whole,
  };
}

/** The answers behind the figure across the assistants. */
async function countedRuns(
  ctx: ReadContext,
  prompt: PromptRow,
  setting: ShownSetting | null,
  rounds: Rounds,
) {
  if (rounds.ids.length === 0) return [];
  const { rows } = await sql<{ id: string; searched: string | null; names_are_read: boolean }>`
    with counted as (${counted(ctx.orgId, prompt.product_id, rounds, setting?.country ?? null, setting?.place ?? null)})
    select s.id, s.searched, ${namesAreRead} as names_are_read from counted s where s.prompt_id = ${prompt.id} and s.state = 'ok'
      and s.named is not null and s.interface = 'consumer' and s.engine = any(${pooledEngines}::text[])`.execute(
    ctx.trx,
  );
  return rows;
}

async function rerunCost(ctx: ReadContext, { id }: PromptRow, { latest: set }: Versions): Promise<Cost> {
  if (set === null) return { micros: 0, whole: true };
  const runs = (set.prompt_runs as Record<string, number>)[id] ?? set.runs_per_round;
  return roundCost(set, [{ id, runs }], await readPrices(ctx));
}
