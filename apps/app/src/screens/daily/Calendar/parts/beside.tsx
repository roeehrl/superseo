/** Around the grid: the hours of this week, the readings, what moved, the ends, the dated changes and the room. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Card, Empty, HBar, List, ListRow, Mono, Note, Stack, Text, Timeline } from '@superseo/ui';
import { type Beside, howWords } from './context.ts';
import { type Calendar, howOf, minutesInZone, minutesOfTime, mondayOf, noonOf, plusDays } from './days.ts';
import { isKnownSurface, readings, surfaceWords } from './items.tsx';

const { useReadPages, useGo } = screenHooks('Calendar');

const separator = ' · ';

/** What of this week has an hour, from today to Sunday, and then what has none. */
export function ByTheHour({ data, beside }: { data: Calendar; beside: Beside }) {
  const { t, format } = useWords();
  const { today, products } = beside;
  const sunday = plusDays(mondayOf(today), 6);
  const left = data.days.filter(({ date }) => date >= today && date <= sunday);
  if (left.length === 0) return null;
  const items = left
    .flatMap((day) => [
      ...day.tasks
        .filter(({ state }) => state !== 'done' && state !== 'skipped' && state !== 'cancelled')
        .map((task) => {
          const release = day.leaving.find(({ task_id }) => task_id === task.id);
          const time = release === undefined ? task.due_time : format.time(release.leaves_at);
          const sortMinutes =
            release === undefined
              ? minutesOfTime(task.due_time)
              : minutesInZone(release.leaves_at, data.time_zone);
          return {
            key: task.id,
            date: day.date,
            time,
            sortMinutes,
            title: task.title,
            detail: [
              t(howWords[howOf(task, day.date, beside)]),
              products.find(({ id }) => id === task.product_id)?.name,
              task.venue?.name,
            ]
              .filter((one) => one !== undefined)
              .join(separator),
          };
        }),
      ...day.leaving
        .filter(({ task_id }) => !day.tasks.some(({ id }) => id === task_id))
        .map(({ approval_id, title, leaves_at, standing_approval_id, venue }) => ({
          key: approval_id,
          date: day.date,
          time: format.time(leaves_at),
          sortMinutes: minutesInZone(leaves_at, data.time_zone),
          title,
          detail: [
            t(standing_approval_id === null ? 'calendar.how.approved' : 'calendar.how.by_itself'),
            venue?.name,
          ]
            .filter((one) => one !== undefined)
            .join(separator),
        })),
    ])
    .sort((a, b) => a.date.localeCompare(b.date) || a.sortMinutes - b.sortMinutes);
  return (
    <Card level={2} title={t('calendar.week.title')} note={data.time_zone} anchor="this-week">
      {items.length === 0 ? (
        <Text tone="dim">{t('calendar.week.nothing')}</Text>
      ) : (
        <Timeline
          label={t('calendar.week.title')}
          items={items.map(({ key, date, time, title, detail }) => ({
            key,
            when: [format.day(noonOf(date)), time ?? t('calendar.week.any_time')].join(separator),
            title,
            detail,
          }))}
        />
      )}
    </Card>
  );
}

/** The next reading of each product, which is never read before its day. */
export function Readings({ data, beside }: { data: Calendar; beside: Beside }) {
  const { t, format } = useWords();
  const go = useGo();
  const all = data.days.flatMap((day) => day.readings.map((reading) => ({ ...reading, date: day.date })));
  return (
    <Card
      level={2}
      title={t('calendar.reading.title')}
      note={t('calendar.reading.note')}
      body="flush"
      anchor="readings"
    >
      {all.length === 0 ? (
        <Empty>{t('calendar.reading.none')}</Empty>
      ) : (
        <List label={t('calendar.reading.title')}>
          {all.map(({ id, product_id, block_start, block_end, state, date }, index) => {
            const product = beside.products.find((one) => one.id === product_id);
            return (
              <ListRow
                key={id}
                title={product?.name ?? ''}
                href={product === undefined ? undefined : go.to('ProductAIAnswers', { product: product.key })}
                meta={t('calendar.reading.block', {
                  from: format.day(noonOf(block_start)),
                  to: format.day(noonOf(block_end)),
                })}
                trail={
                  <Mono size="small">{[format.day(noonOf(date)), t(readings[state])].join(separator)}</Mono>
                }
                last={index === all.length - 1}
              />
            );
          })}
        </List>
      )}
    </Card>
  );
}

/** Each date that was changed, and why. */
export function Moved({ data }: { data: Calendar }) {
  const { t, format } = useWords();
  const moves = data.days.flatMap((day) => day.moves);
  if (moves.length === 0) return null;
  return (
    <Note icon="compass" title={t('calendar.moved.title', { count: moves.length })} anchor="moved">
      <Stack gap={8}>
        {moves.map(({ task_id, title, from, to, at, reason }) => (
          <Text key={`${task_id} ${at}`} size="small">
            {reason === null
              ? t('calendar.moved.one', {
                  title,
                  from: format.day(noonOf(from)),
                  to: format.day(noonOf(to)),
                })
              : t('calendar.moved.why', {
                  title,
                  from: format.day(noonOf(from)),
                  to: format.day(noonOf(to)),
                  reason,
                })}
          </Text>
        ))}
      </Stack>
    </Note>
  );
}

export function Ends({ read }: { read: ReadPages<DataOf<'main', 'standing.list'>> }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      level={2}
      title={t('calendar.ends.title')}
      body="flush"
      footer={
        <Text size="small" tone="dim">
          {t('calendar.ends.about')}
        </Text>
      }
    >
      <ListReading read={read} empty={<Empty>{t('calendar.ends.none')}</Empty>}>
        {(items) => (
          <List label={t('calendar.ends.title')}>
            {items.map(({ id, sentence, product, ends_at, ends_soon, paused }, index) => (
              <ListRow
                key={id}
                anchor={`standing-${id}`}
                title={sentence}
                href={go.to('StandingApprovalDetail', { standing: id })}
                meta={[
                  ...(product === null ? [] : [product.name]),
                  ...(paused === null ? [] : [t('calendar.ends.paused')]),
                ].join(separator)}
                trail={
                  <Text size="small" tone={ends_soon ? 'magenta' : 'ink'}>
                    {format.day(ends_at)}
                  </Text>
                }
                last={index === items.length - 1}
              />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}

export function DatedChanges({ data }: { data: Calendar }) {
  const { t, format } = useWords();
  const changes = data.days.flatMap((day) => day.dated_changes.map((one) => ({ ...one, date: day.date })));
  return (
    <Card level={2} title={t('calendar.changes.title')} anchor="dated-changes">
      {changes.length === 0 ? (
        <Text size="small" tone="dim">
          {t('calendar.changes.none')}
        </Text>
      ) : (
        <Timeline
          label={t('calendar.changes.title')}
          items={changes.map(({ id, date, surface, what }) => {
            const surfaceName = isKnownSurface(surface) ? t(surfaceWords[surface]) : surface;
            return {
              key: id,
              when: format.day(noonOf(date)),
              title: what?.title ?? t('calendar.item.change', { surface: surfaceName }),
              detail: what?.summary ?? undefined,
            };
          })}
        />
      )}
    </Card>
  );
}

type Held = DataOf<'main', 'account.list'>['items'][number]['pacing']['held_by'][number];
const heldBy = {
  paused: 'calendar.room.paused',
  removed: 'calendar.room.removed',
  stopped: 'calendar.room.stopped',
  restricted: 'calendar.room.restricted',
  too_young: 'calendar.room.too_young',
  share: 'calendar.room.share',
} as const satisfies Record<Held, string>;

export function RoomLeft({ product_id }: { product_id: string | undefined }) {
  const { t, format } = useWords();
  const read = useReadPages(
    'account.list',
    { limit: 50, ...(product_id === undefined ? {} : { product_id }) },
    { events: ['placement.*', 'connection.*'] },
  );
  return (
    <Card level={2} title={t('calendar.room.title')} note={t('calendar.room.note')} anchor="room">
      <ListReading
        read={read}
        empty={
          <Text size="small" tone="dim">
            {t('calendar.room.none')}
          </Text>
        }
      >
        {(items) => (
          <Stack gap={12}>
            {items.map(({ id, handle, place, pacing }) => {
              const { week, held_by } = pacing;
              return (
                <Stack key={id} gap={2}>
                  <HBar
                    label={t('calendar.room.account', { place: place.name, handle })}
                    share={week.most === 0 ? 0 : Math.min(1, week.used / week.most)}
                    value={t('calendar.room.of', {
                      used: format.number(week.used),
                      most: format.number(week.most),
                    })}
                    state={week.left === 0 ? 'magenta' : 'sea'}
                  />
                  {held_by.length === 0 ? null : (
                    <Text size="tiny" tone="watch">
                      {format.list(held_by.map((one) => t(heldBy[one])))}
                    </Text>
                  )}
                </Stack>
              );
            })}
          </Stack>
        )}
      </ListReading>
    </Card>
  );
}
