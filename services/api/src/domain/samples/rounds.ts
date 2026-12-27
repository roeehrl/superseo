/** Rounds as every answer shows them, and when the next one opens. Chapter 21 section 18. */
import type { MainData, Wire } from '@superseo/api-contract/ops';
import type { SampleRounds } from '@superseo/db';
import type { Selectable } from 'kysely';
import { sql } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { engineName, enginePlace } from './engines.ts';
import { type SetRow, settingOf } from './set.ts';

export type RoundRow = Selectable<SampleRounds>;
export type ShownRound = Wire<MainData<'sample.round_get'>>['round'];
type RoundEngine = MainData<'sample.round_get'>['engines'][number];

/** The set of the scheduled round before each of these, where there is one. */
async function setsBefore(ctx: ReadContext, rounds: readonly RoundRow[]): Promise<Map<string, string>> {
  if (rounds.length === 0) return new Map();
  const { rows } = await sql<{ id: string; prompt_set_id: string }>`
    select r.id, before.prompt_set_id from sample_rounds r
    join prompt_sets own on own.org_id = r.org_id and own.id = r.prompt_set_id
    cross join lateral (
      select b.prompt_set_id from sample_rounds b
      join prompt_sets o on o.org_id = b.org_id and o.id = b.prompt_set_id and o.setting = own.setting
      where b.org_id = r.org_id and b.product_id = r.product_id and b.trigger = 'schedule'
        and b.state in ('open', 'closed', 'stopped') and b.opens_at < r.opens_at
      order by b.opens_at desc limit 1
    ) before
    where r.org_id = ${ctx.orgId} and r.trigger = 'schedule'
      and r.id = any(${rounds.map(({ id }) => id)}::uuid[])`.execute(ctx.trx);
  return new Map(rows.map((row) => [row.id, row.prompt_set_id]));
}

/** The version that the scheduled round before this one asked, when it was another. */
export async function setBefore(ctx: ReadContext, round: RoundRow): Promise<string | null> {
  const before = (await setsBefore(ctx, [round])).get(round.id);
  return before === undefined || before === round.prompt_set_id ? null : before;
}

export async function showRounds(ctx: ReadContext, rounds: readonly RoundRow[]): Promise<ShownRound[]> {
  if (rounds.length === 0) return [];
  const before = await setsBefore(ctx, rounds);
  const sets = await ctx.trx
    .selectFrom('prompt_sets')
    .select(['id', 'setting'])
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', [...new Set(rounds.map(({ prompt_set_id }) => prompt_set_id))])
    .execute();
  const settings = new Map(sets.map((set) => [set.id, settingOf(set)]));
  const alone = rounds.flatMap(({ only_prompt_id }) => (only_prompt_id === null ? [] : [only_prompt_id]));
  const prompts = new Map(
    alone.length === 0
      ? []
      : (
          await ctx.trx
            .selectFrom('prompts')
            .select(['id', 'text'])
            .where('org_id', '=', ctx.orgId)
            .where('id', 'in', [...new Set(alone)])
            .execute()
        ).map((prompt) => [prompt.id, prompt] as const),
  );
  const named = await actorsOf(
    ctx,
    rounds.map((row) => ({ by: row.asked_by, via: row.asked_via_login_id })),
  );
  return rounds.map((row) => ({
    id: row.id,
    product_id: row.product_id,
    prompt_set_id: row.prompt_set_id,
    set_version: row.set_version,
    setting: settings.get(row.prompt_set_id) ?? { country: null, language: null },
    trigger: row.trigger as ShownRound['trigger'],
    only_kind: row.only_kind as ShownRound['only_kind'],
    only_prompt: row.only_prompt_id === null ? null : (prompts.get(row.only_prompt_id) ?? null),
    asked_by: named({ by: row.asked_by, via: row.asked_via_login_id }),
    state: row.state as ShownRound['state'],
    state_reason: row.state_reason,
    opens_at: row.opens_at.toISOString(),
    opened_at: row.opened_at?.toISOString() ?? null,
    closed_at: row.closed_at?.toISOString() ?? null,
    planned: row.planned,
    read: row.read,
    failed: row.failed,
    estimated_cost_micros: row.estimated_cost_micros,
    cost_micros: row.cost_micros,
    is_partial: row.state === 'stopped',
    in_headline: row.trigger === 'schedule',
    set_changed: before.has(row.id) && before.get(row.id) !== row.prompt_set_id,
    skipped_engines: Object.entries(row.skipped_engines as Record<string, string>)
      .map(([engine, reason]) => ({ engine, name: engineName(engine), reason }))
      .sort((a, b) => enginePlace(a.engine) - enginePlace(b.engine)),
  }));
}

/** What each engine did in one round. */
export async function roundEngines(ctx: ReadContext, roundId: string): Promise<RoundEngine[]> {
  const { rows } = await sql<{
    engine: string;
    interface: RoundEngine['interface'];
    failed_reason: string | null;
    planned: number;
    answered: number;
    not_read: number;
    failed: number;
    named: number;
    cost_micros: string;
  }>`
    select engine, interface, failed_reason, count(*)::integer as planned,
      count(*) filter (where state = 'ok')::integer as answered,
      count(*) filter (where state = 'ok' and named is null)::integer as not_read,
      count(*) filter (where state = 'failed')::integer as failed,
      count(*) filter (where state = 'ok' and named)::integer as named,
      sum(cost_micros) as cost_micros
    from samples where org_id = ${ctx.orgId} and round_id = ${roundId}
    group by engine, interface, failed_reason order by failed_reason`.execute(ctx.trx);
  const engines = new Map<string, RoundEngine>();
  for (const row of rows) {
    const key = `${row.engine} ${row.interface}`;
    const one = engines.get(key) ?? {
      engine: row.engine,
      name: engineName(row.engine),
      interface: row.interface,
      planned: 0,
      answered: 0,
      not_read: 0,
      failed: 0,
      named: 0,
      cost_micros: 0,
      failed_reasons: [],
    };
    engines.set(key, {
      ...one,
      planned: one.planned + row.planned,
      answered: one.answered + row.answered,
      not_read: one.not_read + row.not_read,
      failed: one.failed + row.failed,
      named: one.named + row.named,
      cost_micros: one.cost_micros + Number(row.cost_micros),
      failed_reasons:
        row.failed === 0 || row.failed_reason === null
          ? one.failed_reasons
          : [...one.failed_reasons, { reason: row.failed_reason, runs: row.failed }],
    });
  }
  return [...engines.values()].sort(
    (a, b) => enginePlace(a.engine) - enginePlace(b.engine) || a.interface.localeCompare(b.interface),
  );
}

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const dayMs = 86_400_000;

/** The next 00:00 UTC of that day of the week. */
export function nextOpening(sampleDay: string, now: Date): Date {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ahead = (weekdays.indexOf(sampleDay) - now.getUTCDay() + 7) % 7;
  return new Date(today + (ahead === 0 ? 7 : ahead) * dayMs);
}

/** Whether a round may still open with the version at that moment. */
export const isRunning = (set: Pick<SetRow, 'ends_on'>, at: Date): boolean =>
  set.ends_on === null || set.ends_on > at.toISOString().slice(0, 10);
