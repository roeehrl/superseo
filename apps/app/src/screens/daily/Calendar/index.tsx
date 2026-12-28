/** Calendar: `/calendar`. Chapter 18a section 8.7. */
import { Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { RunsAloneUntil } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Empty,
  Link,
  MainAside,
  PageHead,
  ProductDot,
  productColor,
  Row,
  Segments,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { byPlace } from '../ApprovalDetail/parts/request.ts';
import { ByTheHour, DatedChanges, Ends, Moved, Readings, RoomLeft } from './parts/beside.tsx';
import type { Beside } from './parts/context.ts';
import {
  type Calendar as Data,
  howOf,
  isEmpty,
  marksOf,
  mondayOf,
  noonOf,
  plusDays,
  type Task,
  type View,
} from './parts/days.ts';
import { Gates } from './parts/gates.tsx';
import { Grid, Meaning } from './parts/grid.tsx';
import { MoveTask } from './parts/move.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Calendar');

const separator = ' · ';
const views = ['month', 'week', 'list'] as const satisfies readonly View[];
const viewWords = {
  month: 'calendar.view.month',
  week: 'calendar.view.week',
  list: 'calendar.view.list',
} as const satisfies Record<View, string>;
const weeks = { month: 5, week: 1, list: 5 } as const satisfies Record<View, number>;

/** What goes out this week, and who it waits for. Another stretch of days has its dates for a title. */
function useTitle(data: Data | null, beside: Beside): string {
  const { t, format } = useWords();
  if (data === null) return t('screen.Calendar');
  const monday = mondayOf(data.today);
  const sunday = plusDays(monday, 6);
  if (data.from > data.today || data.to < data.today)
    return t('calendar.title.days', {
      from: format.day(noonOf(data.from)),
      to: format.day(noonOf(data.to)),
    });
  const hows = data.days
    .filter(({ date }) => date >= data.today && date <= sunday)
    .flatMap((day) => day.tasks.map((task) => howOf(task, day.date, beside)));
  const alone = hows.filter((how) => how === 'by_itself' || how === 'approved').length;
  const waits = hows.filter((how) => how === 'waits').length;
  if (alone === 0 && waits === 0) return t('calendar.title.quiet');
  if (waits === 0) return t('calendar.title.alone', { count: alone });
  if (alone === 0) return t('calendar.title.waits', { count: waits });
  return `${t('calendar.title.alone', { count: alone })} ${t('calendar.title.waits', { count: waits })}`;
}

function Calendar() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [{ view: asked, from, product: key }, setParams] = useParams();
  const [moving, setMoving] = useState<Task | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const view: View = asked ?? 'month';

  const products = useProducts();
  const all = products.state === 'ready' ? byPlace(products.data.items) : [];
  const product = all.find((one) => one.key === key);
  const isReady = key === null || products.state === 'ready' || products.state === 'failed';
  const of = product === undefined ? {} : { product_id: product.id };
  const monday = from === null ? null : mondayOf(from);

  const read = useRead(
    'queue.calendar',
    isReady ? { ...of, ...(monday === null ? {} : { from: monday, to: plusDays(monday, 34) }) } : null,
    { events: ['task.*', 'approval.*', 'plan_item.*'] },
  );
  const standing = useReadPages(
    'standing.list',
    isReady ? { states: ['active', 'paused'], limit: 200, ...of } : null,
    {
      events: ['standing.*'],
    },
  );
  useEveryPage(standing);
  const runway = useRead('queue.runway_get', isReady ? of : null, {
    events: ['standing.*', 'runway.low', 'approval.*', 'decision.*', 'pause.*', 'connection.*', 'mailbox.*'],
  });
  const decisions = useReadPages('decision.list', isReady ? { state: 'waiting', limit: 200, ...of } : null, {
    events: ['decision.*'],
  });
  useEveryPage(decisions);

  const data = read.state === 'ready' ? read.data : null;
  const beside: Beside = {
    zone: data?.time_zone ?? 'UTC',
    today: data?.today ?? clock.now().toISOString().slice(0, 10),
    products: all,
    standing: standing.items,
    decisions: decisions.items,
    runway: runway.state === 'ready' ? runway.data : null,
    onMove: setMoving,
  };
  const title = useTitle(data, beside);
  const start = monday ?? data?.from ?? mondayOf(beside.today);
  const step = weeks[view] * 7;
  const shown = data === null ? [] : view === 'week' ? data.days.slice(0, 7) : data.days;
  const isBare = data !== null && shown.every((day) => isEmpty(day, marksOf(day.date, beside.zone, beside)));
  const planned = product === undefined ? all : [product];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={
          data === null
            ? undefined
            : [
                t('calendar.eyebrow.days', {
                  from: format.day(noonOf(shown[0]?.date ?? data.from)),
                  to: format.day(noonOf(shown.at(-1)?.date ?? data.to)),
                }),
                t('calendar.eyebrow.today', { day: format.day(noonOf(data.today)) }),
              ].join(separator)
        }
        title={title}
        sub={t('calendar.sub')}
        actions={
          <>
            <Segments<View>
              label={t('calendar.view.label')}
              value={view}
              onChange={(next) => setParams({ view: next === 'month' ? null : next })}
              options={views.map((value) => ({ value, label: t(viewWords[value]) }))}
              anchor="view"
            />
            <Button
              label={t('calendar.earlier')}
              icon="left"
              kind="ghost"
              anchor="earlier"
              onPress={() => setParams({ from: plusDays(start, -step) })}
            />
            <Button
              label={t('calendar.to_today')}
              anchor="to-today"
              disabled={from === null}
              onPress={() => setParams({ from: null })}
            />
            <Button
              label={t('calendar.later')}
              iconEnd="right"
              kind="ghost"
              anchor="later"
              onPress={() => setParams({ from: plusDays(start, step) })}
            />
          </>
        }
      />
      <Announce>
        {moved === null ? null : <Text>{t('calendar.move.done', { day: format.day(noonOf(moved)) })}</Text>}
      </Announce>
      <Reading read={runway}>
        {(horizon) => (
          <Card label={t('calendar.horizon')}>
            <RunsAloneUntil data={horizon} product={product?.id} />
          </Card>
        )}
      </Reading>
      <Row wrap gap={12} justify="spread">
        {all.length > 1 ? (
          <Segments
            label={t('calendar.product')}
            value={product?.key ?? ''}
            onChange={(next) => setParams({ product: next === '' ? null : next })}
            options={[
              { value: '', label: t('calendar.all') },
              ...all.map((one) => ({
                value: one.key,
                label: one.name,
                lead: <ProductDot color={productColor(one.place)} />,
              })),
            ]}
            anchor="products"
          />
        ) : null}
        <Meaning />
      </Row>
      <Reading read={read}>
        {(calendar) => (
          <Stack gap={24}>
            {isBare ? (
              <Empty icon="calendar" anchor="nothing">
                {t('calendar.empty')}
              </Empty>
            ) : null}
            {isBare ? (
              <Row wrap gap={12}>
                {planned.map((one) => (
                  <Link key={one.id} href={go.to('ProductPlan', { product: one.key })}>
                    {t('calendar.plan_of', { product: one.name })}
                  </Link>
                ))}
              </Row>
            ) : null}
            {isBare && view === 'list' ? null : <Grid view={view} data={calendar} beside={beside} />}
            <Moved data={calendar} />
            <MainAside
              aside={
                <Stack>
                  <Ends read={standing} />
                  <DatedChanges data={calendar} />
                  <RoomLeft product_id={product?.id} />
                </Stack>
              }
            >
              <Stack>
                <ByTheHour data={calendar} beside={beside} />
                <Gates data={calendar} product_id={product?.id} />
                <Readings data={calendar} beside={beside} />
              </Stack>
            </MainAside>
          </Stack>
        )}
      </Reading>
      {moving === null ? null : (
        <MoveTask
          key={moving.id}
          task={moving}
          today={beside.today}
          onClose={() => setMoving(null)}
          onMoved={(day) => {
            setMoving(null);
            setMoved(day);
          }}
        />
      )}
    </Stack>
  );
}

export default defineScreen('Calendar', {
  Component: Calendar,
  title: (t) => t('screen.Calendar'),
});
