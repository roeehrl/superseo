/** Today: `/today`. Chapter 18a section 8.1, chapter 28 section 7. */
import { designPhrases } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { RunsAloneUntil } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Empty,
  MainAside,
  Note,
  PageHead,
  ProductDot,
  productColor,
  Segments,
  Stack,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { byPlace } from '../ApprovalDetail/parts/request.ts';
import { dayIn } from '../Calendar/parts/days.ts';
import { Ask, type Asked } from './parts/ask.tsx';
import { AgentsAtWork, ThisWeek } from './parts/beside.tsx';
import { Decided } from './parts/decided.tsx';
import { Figures } from './parts/figures.tsx';
import { FirstStop, Proposed, Stopped } from './parts/stops.tsx';
import { Queue } from './parts/tasks.tsx';
import { refresh, startOfYesterday, type Task } from './parts/today.ts';
import { WentOut } from './parts/went.tsx';

const { useRead, useReadPages, useAct, useParams, useGo } = screenHooks('Main');

function Main() {
  const { t, format, locale } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [{ product: key }, setParams] = useParams();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [told, setTold] = useState<{ says: string; reopen: Task | null } | null>(null);

  const products = useProducts();
  const all = products.state === 'ready' ? byPlace(products.data.items) : [];
  const product = all.find((one) => one.key === key);
  const product_id = product?.id;
  const isReady = key === null || products.state === 'ready' || products.state === 'failed';
  const of = product_id === undefined ? {} : { product_id };

  const runway = useRead('queue.runway_get', isReady ? of : null, {
    events: [
      'runway.low',
      'standing.*',
      'approval.*',
      'decision.*',
      'pause.*',
      'connection.*',
      'mailbox.*',
      'handoff.*',
    ],
  });
  const standing = useReadPages(
    'standing.list',
    isReady ? { ...of, states: ['active', 'paused', 'proposed'], limit: 200 } : null,
    { events: ['standing.*', 'approval.*'] },
  );
  useEveryPage(standing);
  const queue = useRead('queue.get', isReady ? of : null, {
    events: ['task.*', 'approval.*', 'handoff.*', 'draft.*', 'product.*'],
  });
  const handoffs = useReadPages('browser.handoff_list', isReady ? { ...of, limit: 50 } : null, {
    events: ['handoff.*', 'session.*'],
  });
  useEveryPage(handoffs);
  const calendar = useRead('queue.calendar', isReady ? of : null, { events: ['task.*', 'approval.*'] });
  const reopen = useAct('task.reopen', { refresh: [...refresh], onDone: () => setTold(null) });

  const now = clock.now();
  const zone = runway.state === 'ready' ? runway.data.time_zone : 'UTC';
  const since = startOfYesterday(now, zone);
  const until = runway.state === 'ready' ? runway.data.runs_alone_until : null;
  const title =
    runway.state !== 'ready'
      ? t('screen.Main')
      : until === null
        ? t('main.title.nothing')
        : designPhrases(locale).runsAloneUntil(format.day(until));
  const stop = runway.state === 'ready' ? runway.data.first_stop : null;
  const isNew = products.state === 'ready' && all.length === 0;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={format.day(now.toISOString())}
        title={title}
        sub={
          stop === null
            ? t('main.sub')
            : t('main.sub_stop', { day: format.day(stop.at), stream: stop.name, move: stop.move.words })
        }
        actions={
          <>
            <Button
              label={t('main.weekly_review')}
              icon="compass"
              href={go.to('WeeklyReview', {})}
              anchor="weekly-review"
            />
            {all.length > 1 ? (
              <Segments
                label={t('main.product')}
                value={product?.key ?? ''}
                onChange={(next) => setParams({ product: next === '' ? null : next })}
                options={[
                  { value: '', label: t('main.all') },
                  ...all.map((one) => ({
                    value: one.key,
                    label: one.name,
                    lead: <ProductDot color={productColor(one.place)} />,
                  })),
                ]}
                anchor="products"
              />
            ) : null}
          </>
        }
      />
      <Announce>
        {told === null ? null : (
          <Note
            state="fair"
            icon="check"
            title={told.says}
            anchor="told"
            actions={
              told.reopen === null ? null : (
                <ActButton
                  act={reopen}
                  input={{ task_id: told.reopen.id }}
                  label={t('main.act.reopen')}
                  size="small"
                  anchor="reopen"
                  elsewhere
                />
              )
            }
          />
        )}
      </Announce>
      <ActAnswer act={reopen} label={t('main.act.reopen')} done={t('main.done.reopened')} />
      {isNew ? (
        <Empty
          icon="plus"
          anchor="no-product"
          action={
            <Button
              label={t('main.new.register')}
              kind="ink"
              href={go.to('Onboard1Register', {})}
              anchor="register"
            />
          }
        >
          {t('main.new.about')}
        </Empty>
      ) : null}
      <Reading read={runway}>
        {(horizon) => (
          <Card label={t('main.horizon')}>
            <Stack gap={16}>
              <RunsAloneUntil data={horizon} product={product_id} board={product_id === undefined} />
              <FirstStop runway={horizon} products={all} />
              <Text size="small" tone="dim">
                {t('main.told')}
              </Text>
            </Stack>
          </Card>
        )}
      </Reading>
      <Stopped product_id={product_id} standing={standing} />
      <Proposed standing={standing} />
      <Figures product_id={product_id} products={all} />
      <MainAside
        width="wide"
        aside={
          <Stack>
            <Decided since={since} from={dayIn(since, zone)} product_id={product_id} products={all} />
            <ThisWeek
              calendar={calendar}
              standing={standing.items}
              runway={runway.state === 'ready' ? runway.data : null}
              products={all}
            />
            <AgentsAtWork product_id={product_id} />
          </Stack>
        }
      >
        <Stack gap={24}>
          <WentOut
            products={all}
            standing={standing}
            since={since}
            from={dayIn(since, zone)}
            product_id={product_id}
          />
          <Queue
            read={queue}
            calendar={calendar}
            handoffs={handoffs.items}
            products={all}
            product={product}
            ask={(next) => {
              setTold(null);
              setAsked(next);
            }}
          />
        </Stack>
      </MainAside>
      {asked === null ? null : (
        <Ask
          asked={asked}
          products={all}
          product={product}
          today={dayIn(now.toISOString(), zone)}
          onClose={() => setAsked(null)}
          onDone={(says, again) => {
            setAsked(null);
            setTold({ says, reopen: again ?? null });
          }}
        />
      )}
    </Stack>
  );
}

export default defineScreen('Main', { Component: Main, title: (t) => t('screen.Main') });
