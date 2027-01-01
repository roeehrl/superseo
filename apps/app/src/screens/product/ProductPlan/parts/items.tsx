/** The items of the plan, by surface, by state or by gate. The one that is open has its record beside them. */
import { stateWord } from '@superseo/i18n';
import { useWords } from '@superseo/screens/define';
import { DecidedWithoutYou, DecisionWaits } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Card, Chip, Dot, Mono, Row, Stack, Table, Text } from '@superseo/ui';
import {
  type Decision,
  gateStates,
  gateWords,
  type Item,
  looks,
  refresh,
  states,
  surfaces,
  surfaceWords,
  useItemPage,
  useItemWords,
} from './plan.ts';

export type Grouping = 'surface' | 'state' | 'gate';

/** When it is decided without the person, or that it waits for one, or what was decided when nobody answered. */
export function Waits({ item, decisions }: { item: Item; decisions: readonly Decision[] }) {
  const { t } = useWords();
  const { waits } = useItemWords();
  if (item.defaulted_at !== null) {
    const decision = decisions.find(({ record_id }) => record_id === item.id);
    return (
      <DecidedWithoutYou
        planItem
        decision={{
          id: decision?.id ?? `plan_item:${item.id}`,
          at: item.defaulted_at,
          can_undo: item.can_undo,
        }}
        name={item.title}
        refresh={[...refresh]}
      />
    );
  }
  if (item.state !== 'proposed') return null;
  const why = waits(item);
  return (
    <Stack gap={2}>
      <DecisionWaits
        would={item.default_action === 'accept' ? t('productPlan.would') : null}
        answer_by={item.answer_by}
      />
      {why === '' ? null : (
        <Text size="small" tone="dim">
          {why}
        </Text>
      )}
    </Stack>
  );
}

function ItemTable({
  label,
  items,
  numberById,
  product,
  open,
  decisions,
}: {
  label: string;
  items: readonly Item[];
  numberById: ReadonlyMap<string, string>;
  product: Product;
  open: string | null;
  decisions: readonly Decision[];
}) {
  const { t, locale } = useWords();
  const { line, lead, gate } = useItemWords();
  const pageOf = useItemPage(product);
  return (
    <Table
      label={label}
      rows={items}
      keyOf={({ id }) => id}
      anchorOf={({ id }) => `plan-item-${id}`}
      hrefOf={({ id }) => pageOf(id)}
      selected={open ?? undefined}
      minWidth={680}
      columns={[
        {
          key: 'no',
          head: t('productPlan.no'),
          share: 0.45,
          text: ({ id }) => numberById.get(id) ?? '',
          cell: ({ id }) => (
            <Mono size="small" tone="faint">
              {numberById.get(id) ?? ''}
            </Mono>
          ),
        },
        {
          key: 'item',
          head: t('productPlan.item'),
          share: 2.8,
          text: ({ title }) => title,
          cell: (item) => (
            <Stack gap={2}>
              <Text weight={600}>{item.title}</Text>
              <Text size="small" tone="faint">
                {line(item)}
              </Text>
            </Stack>
          ),
        },
        {
          key: 'state',
          head: t('productPlan.state'),
          share: 1.7,
          text: ({ state }) => stateWord(locale, 'plan_items', state),
          cell: (item) => (
            <Stack gap={4}>
              <Chip state={looks[item.state]}>{stateWord(locale, 'plan_items', item.state)}</Chip>
              <Waits item={item} decisions={decisions} />
            </Stack>
          ),
        },
        {
          key: 'gate',
          head: t('productPlan.gate'),
          share: 1.7,
          text: gate,
          cell: (item) => (
            <Row gap={6} align="start" anchor={`gate-${item.id}`} label={gate(item)}>
              {item.gates.length === 0 ? null : (
                <Dot
                  state={
                    item.gate_state === 'open'
                      ? 'fair'
                      : item.gate_state === 'blocked_on'
                        ? 'magenta'
                        : 'plain'
                  }
                  ring={item.gate_state === 'blocked_until' || item.gate_state === 'unknown'}
                />
              )}
              <Text size="small">{gate(item)}</Text>
            </Row>
          ),
        },
        {
          key: 'lead',
          head: t('productPlan.lead'),
          share: 0.9,
          cell: ({ lead_time_days }) => lead(lead_time_days),
        },
      ]}
    />
  );
}

export function Items({
  items,
  grouping,
  product,
  open,
  decisions,
}: {
  items: readonly Item[];
  grouping: Grouping;
  product: Product;
  open: string | null;
  decisions: readonly Decision[];
}) {
  const { t, format, locale } = useWords();
  const numberById = new Map(items.map((item, index) => [item.id, `P${format.number(index + 1)}`]));
  const groups: readonly { key: string; name: string; items: readonly Item[] }[] =
    grouping === 'surface'
      ? surfaces.map((key) => ({
          key,
          name: t(surfaceWords[key]),
          items: items.filter(({ surface }) => surface === key),
        }))
      : grouping === 'state'
        ? [...states, 'withdrawn' as const].map((key) => ({
            key,
            name: stateWord(locale, 'plan_items', key),
            items: items.filter(({ state }) => state === key),
          }))
        : gateStates.map((key) => ({
            key,
            name: t(gateWords[key]),
            items: items.filter(({ gate_state }) => gate_state === key),
          }));
  return (
    <Stack gap={16}>
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => {
          const done = group.items.filter(({ state }) => state === 'done').length;
          return (
            <Card
              key={group.key}
              title={group.name}
              level={2}
              note={
                grouping === 'state'
                  ? format.number(group.items.length)
                  : t('productPlan.group_done', { done: format.number(done), count: group.items.length })
              }
              body="flush"
              anchor={`group-${group.key}`}
            >
              <ItemTable
                label={group.name}
                items={group.items}
                numberById={numberById}
                product={product}
                open={open}
                decisions={decisions}
              />
            </Card>
          );
        })}
    </Stack>
  );
}
