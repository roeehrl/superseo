/** The tasks of the next seven days: the day, the route, and which of them would move faster with the person. */
import { routeWord, stateWord } from '@superseo/i18n';
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { ActorName, dayIn, plusDays, RouteMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Chip, type ChipProps, Empty, Grow, Link, Row, Stack, Table, Text } from '@superseo/ui';

const { useReadPages, useGo } = screenHooks('ProductOverview');

type Task = DataOf<'main', 'task.list'>['items'][number];

const looks = {
  scheduled: 'plain',
  preparing: 'sea',
  needs_person: 'magenta',
  held: 'watch',
  sending: 'sea',
  done: 'fair',
  skipped: 'plain',
  not_posted: 'plain',
  cancelled: 'plain',
} as const satisfies Record<Task['state'], ChipProps['state']>;

const leavesWords = {
  by_itself: 'productOverview.task.by_itself',
  approved: 'productOverview.task.approved',
  needs_yes: 'productOverview.task.needs_yes',
  by_hand: 'productOverview.task.by_hand',
  nothing: 'productOverview.task.nothing',
} as const satisfies Record<NonNullable<Task['leaves']>['how'], string>;

/** Those that go on or are done. What was left out needs nobody any more. */
const states = ['scheduled', 'preparing', 'needs_person', 'held', 'sending', 'done'] as const;

export function Tasks({ product, zone }: { product: Product; zone: string }) {
  const { t, format, locale } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const from = dayIn(clock.now().getTime(), zone);
  const to = plusDays(from, 6);
  const list = useReadPages(
    'task.list',
    { product_id: product.id, due_from: from, due_to: to, states: [...states], limit: 200 },
    { events: ['task.*', 'approval.*', 'draft.*', 'standing.*'] },
  );
  const isWhole = useEveryPage(list);
  const rows = list.items.toSorted((one, other) => one.due_date.localeCompare(other.due_date));
  const waiting = rows.filter(({ state }) => state === 'needs_person');
  const byHand = rows.filter(({ leaves, state }) => leaves?.how === 'by_hand' && state !== 'done').length;
  const minutes = waiting.reduce((sum, one) => sum + one.minutes, 0);

  const pageOf = ({ draft_id: draft, text_tier, plan_item_id: item }: Task): string | undefined =>
    draft !== null
      ? go.to(text_tier === 'brief_only' ? 'Brief' : 'Draft', { draft })
      : item !== null
        ? go.to('ProductPlan', { product: product.key, item })
        : undefined;
  const leaves = (task: Task) => (task.leaves === null ? '' : t(leavesWords[task.leaves.how]));

  return (
    <Card
      title={t('productOverview.task.title')}
      level={2}
      note={t('productOverview.task.days', { from: format.day(from), to: format.day(to) })}
      body="flush"
      anchor="tasks"
      actions={
        <Button
          label={t('productOverview.task.calendar')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('Calendar', { product: product.key })}
          anchor="open-calendar"
        />
      }
      footer={
        <Row wrap gap={12}>
          {isWhole && rows.length > 0 ? (
            <Text size="small" tone="dim">
              {[
                t('productOverview.task.faster', { count: waiting.length, all: format.number(rows.length) }),
                ...(byHand === 0 ? [] : [t('productOverview.task.hand_count', { count: byHand })]),
                ...(minutes === 0 ? [] : [t('productOverview.task.minutes', { count: minutes })]),
              ].join(' ')}
            </Text>
          ) : null}
          <Grow />
          <Link href={go.to('Main', { product: product.key })} size="small" anchor="open-today">
            {t('productOverview.task.today')}
          </Link>
        </Row>
      }
    >
      <ListReading read={list} empty={<Empty icon="calendar">{t('productOverview.task.none')}</Empty>}>
        {() => (
          <Table
            label={t('productOverview.task.title')}
            rows={rows}
            keyOf={({ id }) => id}
            anchorOf={({ id }) => `task-${id}`}
            hrefOf={pageOf}
            minWidth={640}
            columns={[
              { key: 'task', head: t('productOverview.task.task'), share: 3, cell: ({ title }) => title },
              {
                key: 'due',
                head: t('productOverview.task.due'),
                share: 0.9,
                cell: ({ due_date }) => format.day(due_date),
              },
              {
                key: 'route',
                head: t('productOverview.task.route'),
                share: 1.1,
                text: ({ route }) =>
                  route === null ? t('productOverview.task.no_post') : routeWord(locale, route),
                cell: ({ route }) =>
                  route === null ? (
                    <Text size="small" tone="faint">
                      {t('productOverview.task.no_post')}
                    </Text>
                  ) : (
                    <RouteMark route={route} />
                  ),
              },
              {
                key: 'who',
                head: t('productOverview.task.who'),
                share: 1.2,
                text: ({ owner }) => owner?.name ?? t('productOverview.task.anyone'),
                cell: ({ owner, state }) =>
                  owner === null ? (
                    <Text size="small" tone="dim">
                      {t(
                        state === 'needs_person'
                          ? 'productOverview.task.anyone'
                          : 'productOverview.task.platform',
                      )}
                    </Text>
                  ) : (
                    <ActorName actor={owner} />
                  ),
              },
              {
                key: 'state',
                head: t('productOverview.task.state'),
                share: 1.3,
                text: (task) => `${stateWord(locale, 'tasks', task.state)}, ${leaves(task)}`,
                cell: (task) => (
                  <Stack gap={2}>
                    <Chip state={looks[task.state]}>{stateWord(locale, 'tasks', task.state)}</Chip>
                    {task.leaves === null ? null : (
                      <Text size="tiny" tone="faint">
                        {leaves(task)}
                      </Text>
                    )}
                  </Stack>
                ),
              },
            ]}
          />
        )}
      </ListReading>
    </Card>
  );
}
