/** The strategy map: whom the product is for, where they meet it, in which places, and this week's tasks. */
import type { DiagramNodeRow, ProductSurface } from '@superseo/api-contract/ops/main/product';
import type { ReadContext } from '../../../context.ts';
import type { SurfaceReading } from '../surfaces.ts';
import { type Asked, type Behind, type Drawing, madeId } from './drawing.ts';
import { placesById, readPlanItems, sourcesOfPlaces } from './records.ts';

const surfaceOfEngine: Readonly<Record<string, ProductSurface | null>> = {
  search: 'search',
  answers: 'answers',
  stores: 'stores',
  oss: 'oss',
  communities: 'communities',
  outreach: 'outreach',
  measure: 'site',
  knowledge: null,
};

const stateOfTask: Readonly<Record<string, DiagramNodeRow['state']>> = {
  scheduled: 'planned',
  preparing: 'agent_works',
  needs_person: 'waits_for_person',
  held: 'held',
  sending: 'agent_works',
  done: 'done',
};
const toneOfTask = (state: string): 'person' | 'agent' | 'plain' =>
  state === 'needs_person' ? 'person' : state === 'preparing' || state === 'sending' ? 'agent' : 'plain';

const dayName = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const dayWords = (day: string): string => dayName.format(new Date(`${day}T00:00:00Z`));

/** "Clicks: 940", or why there is no number. */
function detailOf(reading: SurfaceReading): string | null {
  const [first] = reading.readings;
  if (first === undefined || reading.value === null) return reading.why;
  return `${first.name}: ${reading.value.toLocaleString('en-US')}`;
}

export const numbersOf = (reading: SurfaceReading): NonNullable<Behind['numbers']> =>
  [...reading.readings, ...reading.beside].map((value) => ({
    name: value.name,
    value: value.value,
    unit: value.unit,
    metric: value.metric,
    source: value.source,
    as_of: value.last_day,
    why: value.state_text,
  }));

export async function drawStrategy(ctx: ReadContext, asked: Asked, drawing: Drawing): Promise<void> {
  const { product, week } = asked;
  drawing.week = week;
  drawing.columns = [
    { id: 'audiences', name: 'Audiences' },
    { id: 'surfaces', name: 'Surfaces' },
    { id: 'places', name: 'Places' },
    { id: 'tasks', name: "This week's tasks" },
  ];
  const surfaceId = (surface: string) => madeId(product.id, 'strategy', `surface ${surface}`);
  const items = (await readPlanItems(ctx, product.id)).filter(({ state }) => state !== 'done');
  const itemsAt = (is: (item: (typeof items)[number]) => boolean) =>
    items.filter(is).map(({ id, title, state }) => ({ id, title, state }));

  const audiences = await ctx.trx
    .selectFrom('audiences')
    .select(['id', 'name', 'description', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('state', '<>', 'removed')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  for (const { id, name, description, state } of audiences) {
    drawing.node(
      {
        id,
        title: name,
        detail: state === 'proposed' ? 'Proposed' : null,
        kind: 'person',
        column: 'audiences',
        record: { kind: 'audience', id },
      },
      {
        what: description === '' ? null : description,
        plan_items: itemsAt(({ audience_id }) => audience_id === id),
        sources: [{ kind: 'audience', id, name, url: null }],
      },
    );
  }

  for (const reading of await asked.readings()) {
    drawing.window ??= reading.readings[0]?.window ?? null;
    const { surface, name, why, readings } = reading;
    const notConnected = readings.length > 0 && readings.every(({ state }) => state === 'not_connected');
    if (notConnected) drawing.missing.push({ part: name, why: why ?? 'Its source is not connected.' });
    drawing.node(
      {
        id: surfaceId(surface),
        title: name,
        detail: detailOf(reading),
        kind: 'platform',
        column: 'surfaces',
        too_small: readings.some(({ state, change }) => state === 'under_floor' || change === 'too_few'),
        not_connected: notConnected,
      },
      {
        what: why,
        numbers: numbersOf(reading),
        plan_items: itemsAt((item) => surfaceOfEngine[item.surface] === surface),
      },
    );
  }

  const tasks = await ctx.trx
    .selectFrom('tasks')
    .leftJoin('campaigns', (join) =>
      join.onRef('campaigns.org_id', '=', 'tasks.org_id').onRef('campaigns.id', '=', 'tasks.campaign_id'),
    )
    .leftJoin('plan_items', (join) =>
      join.onRef('plan_items.org_id', '=', 'tasks.org_id').onRef('plan_items.id', '=', 'tasks.plan_item_id'),
    )
    .select([
      'tasks.id',
      'tasks.title',
      'tasks.reason',
      'tasks.engine',
      'tasks.state',
      'tasks.route',
      'tasks.text_tier',
      'tasks.due_date',
      'tasks.held_reason',
      'tasks.venue_id',
      'plan_items.id as item_id',
      'plan_items.title as item_title',
      'plan_items.state as item_state',
      'campaigns.audience_id as campaign_audience_id',
      'plan_items.audience_id as item_audience_id',
    ])
    .where('tasks.org_id', '=', ctx.orgId)
    .where('tasks.product_id', '=', product.id)
    .where('tasks.due_date', '>=', week.from)
    .where('tasks.due_date', '<=', week.to)
    .where('tasks.state', 'in', Object.keys(stateOfTask))
    .orderBy('tasks.due_date')
    .orderBy('tasks.id')
    .execute();

  // Where the product takes part has its place in the drawing also in a week without a task.
  const active = await ctx.trx
    .selectFrom('product_venues')
    .select(['venue_id', 'fit_reason'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('state', '=', 'active')
    .execute();
  const places = await placesById(ctx, [
    ...items.map(({ venue_id }) => venue_id),
    ...tasks.map(({ venue_id }) => venue_id),
    ...active.map(({ venue_id }) => venue_id),
  ]);
  const cited = await sourcesOfPlaces(ctx, product.id, [...places.keys()]);
  for (const place of places.values()) {
    drawing.node(
      {
        id: place.id,
        title: place.name,
        detail: tasks.some(({ venue_id }) => venue_id === place.id) ? null : 'No task this week',
        kind: 'outside',
        column: 'places',
        route: place.route,
        text_tier: place.text_tier,
        record: { kind: 'venue', id: place.id },
      },
      {
        what: active.find(({ venue_id }) => venue_id === place.id)?.fit_reason || null,
        plan_items: itemsAt(({ venue_id }) => venue_id === place.id),
        sources: cited.get(place.id) ?? [],
      },
    );
  }

  for (const item of items) {
    const surface = surfaceOfEngine[item.surface] ?? null;
    if (surface === null) continue;
    if (item.audience_id !== null) drawing.link(item.audience_id, surfaceId(surface));
    if (item.venue_id !== null) drawing.link(surfaceId(surface), item.venue_id);
  }
  for (const task of tasks) {
    const surface = surfaceOfEngine[task.engine] ?? null;
    const held = task.state === 'held' && task.held_reason !== null ? `. Held: ${task.held_reason}` : '';
    drawing.node(
      {
        id: task.id,
        title: task.title,
        detail: `${dayWords(task.due_date)}${held}`,
        kind: task.state === 'needs_person' ? 'person' : task.state === 'held' ? 'decision' : 'agent',
        column: 'tasks',
        route: task.route as DiagramNodeRow['route'],
        text_tier: task.text_tier as DiagramNodeRow['text_tier'],
        state: stateOfTask[task.state] ?? null,
        record: { kind: 'task', id: task.id },
      },
      {
        what: task.reason,
        plan_items:
          task.item_id === null
            ? []
            : [{ id: task.item_id, title: task.item_title ?? '', state: task.item_state ?? '' }],
        sources: [{ kind: 'task', id: task.id, name: task.title, url: null }],
      },
    );
    const line = { tone: toneOfTask(task.state), dashed: task.state === 'held' };
    const audience = task.item_audience_id ?? task.campaign_audience_id;
    if (surface !== null && audience !== null) drawing.link(audience, surfaceId(surface));
    if (task.venue_id !== null) {
      if (surface !== null) drawing.link(surfaceId(surface), task.venue_id);
      drawing.link(task.venue_id, task.id, line);
    } else if (surface !== null) drawing.link(surfaceId(surface), task.id, line);
  }
  // A place that no item and no task leads to yet is a place among people.
  const reached = new Set(drawing.links().map(({ to }) => to));
  for (const place of places.values()) {
    if (!reached.has(place.id)) drawing.link(surfaceId('communities'), place.id, { dashed: true });
  }
}
