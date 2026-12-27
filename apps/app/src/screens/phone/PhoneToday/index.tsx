/** Today on a phone: `/today`. Chapter 18b section 6.1, chapter 28 section 7. */
import { designPhrases } from '@superseo/i18n';
import { ListReading, Reading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { PhonePage, useProducts } from '@superseo/screens/shell';
import { Announce, Button, Col, Link, Note, Row, Text } from '@superseo/ui';
import { dayMs } from '@superseo/ui/charts';
import { useState } from 'react';
import { Proposed, RunsAlone, Stopped } from './parts/alone.tsx';
import { LeftTheList } from './parts/gone.tsx';
import { hasNoEnd, startOfDay } from './parts/horizon.tsx';
import { Queue } from './parts/queue.tsx';
import { ItemSheet, type Sheet } from './parts/sheet.tsx';
import { asRead, type Queue as Data, dayIn, startOfYesterday, useStartOf } from './parts/today.ts';
import { WentOut } from './parts/went.tsx';

const { useRead, useReadPages, useGo } = screenHooks('PhoneToday');

const noticeEvents = ['notice.*', 'runway.low', 'standing.*', 'handoff.*', 'approval.*'] as const;

/** The time that all of it takes, and the way through it. It is offered, and never owed. */
function Foot({ queue }: { queue: Data | null }) {
  const { t } = useWords();
  const go = useGo();
  const startOf = useStartOf();
  const all = queue?.groups.flatMap(({ tasks, others }) => [...tasks, ...others]) ?? [];
  const minutes = all.reduce((sum, one) => sum + (one.minutes ?? 0), 0);
  const start = queue === null ? null : startOf(queue.groups);
  return (
    <Row justify="spread" gap={12}>
      <Col gap={0}>
        {minutes === 0 ? null : (
          <Row gap={6} align="baseline">
            <Text weight={600}>{t('phoneToday.foot.time', { count: minutes })}</Text>
            <Text size="small" tone="faint">
              {t('phoneToday.foot.for', { count: all.length })}
            </Text>
          </Row>
        )}
        <Link size="small" href={go.to('WeeklyReview', {})}>
          {t('phoneToday.foot.review')}
        </Link>
      </Col>
      {start === null ? null : (
        <Button
          label={t('phoneToday.foot.start')}
          kind="primary"
          iconEnd="arrow"
          href={start}
          anchor="start"
        />
      )}
    </Row>
  );
}

function PhoneToday() {
  const { t, format, locale } = useWords();
  const { clock } = useEngine();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const products = useProducts();
  const all = products.state === 'ready' ? products.data.items : [];
  const runway = useRead(
    'queue.runway_get',
    {},
    {
      events: ['runway.low', 'standing.*', 'approval.*', 'pause.*', 'connection.*', 'mailbox.*', 'handoff.*'],
    },
  );
  const stops = useReadPages(
    'notification.list',
    { urgencies: ['stop'], is_open: true, limit: 200 },
    { events: [...noticeEvents] },
  );
  useEveryPage(stops);
  const asks = useReadPages(
    'notification.list',
    { urgencies: ['needs_you'], is_open: true, limit: 200 },
    { events: [...noticeEvents] },
  );
  useEveryPage(asks);
  const standing = useReadPages(
    'standing.list',
    { states: ['active', 'paused', 'proposed'], limit: 200 },
    { events: ['standing.*', 'approval.*'] },
  );
  useEveryPage(standing);
  const queue = useRead(
    'queue.get',
    {},
    { events: ['task.*', 'approval.*', 'handoff.*', 'draft.*', 'product.*'] },
  );

  const now = clock.now();
  const zone = runway.state === 'ready' ? runway.data.time_zone : 'UTC';
  const since = startOfYesterday(now, zone);
  const from = dayIn(since, zone);
  const until = runway.state === 'ready' ? runway.data.runs_alone_until : null;
  const days =
    until === null
      ? 0
      : Math.round((startOfDay(new Date(until).getTime(), zone) - startOfDay(now.getTime(), zone)) / dayMs);
  const notices = stops.state === 'ready' ? stops.items : [];
  const asked = asks.state === 'ready' ? asks.items : [];
  const standingRead = asRead(standing);
  const close = () => setSheet(null);

  return (
    <PhonePage
      title={
        runway.state !== 'ready'
          ? t('screen.PhoneToday')
          : until === null
            ? t(hasNoEnd(runway.data) ? 'phoneToday.title.no_end' : 'phoneToday.title.nothing')
            : designPhrases(locale).runsAloneUntil(format.day(until))
      }
      sub={
        until === null
          ? undefined
          : days <= 0
            ? t('phoneToday.sub.today')
            : t('phoneToday.sub', { count: days })
      }
      foot={<Foot queue={queue.state === 'ready' ? queue.data : null} />}
    >
      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>
      <Stopped notices={stops} standing={standingRead} runway={runway} />
      <ListReading read={asks} loading={null} empty={null}>
        {() => null}
      </ListReading>
      <Reading read={runway}>
        {(data) => <RunsAlone runway={data} notices={[...notices, ...asked]} products={all} />}
      </Reading>
      {standingRead.state === 'ready' ? <Proposed standing={standingRead.data} /> : null}
      <WentOut standing={standingRead} since={since} from={from} products={all} />
      {standing.state === 'ready' && standing.moreFault !== null ? (
        <ListReading read={standing} loading={null} empty={null}>
          {() => null}
        </ListReading>
      ) : null}
      <Queue
        read={queue}
        products={all}
        asks={asked}
        open={(next) => {
          setTold(null);
          setSheet(next);
        }}
      />
      <LeftTheList since={since} />
      {sheet === null ? null : (
        <ItemSheet
          sheet={sheet}
          onClose={close}
          onDone={(says) => {
            close();
            setTold(says);
          }}
        />
      )}
    </PhonePage>
  );
}

export default defineScreen('PhoneToday', {
  Component: PhoneToday,
  title: (t) => t('screen.PhoneToday'),
});
