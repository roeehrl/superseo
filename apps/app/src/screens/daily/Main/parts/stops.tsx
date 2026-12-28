/** What stops first and what has stopped, who it waits for, and what someone left until a date. */
import { designPhrases } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { NoticeRow, UrgencyMark, useLeftWords } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Link, List, ListRow, Note, Row, Stack, Text } from '@superseo/ui';
import { isNear } from '@superseo/ui/charts';
import { type Runway, separator, useMovePage } from './today.ts';

const { useRead, useGo } = screenHooks('Main');

type StandingRead = ReadPages<DataOf<'main', 'standing.list'>>;

/** The first stop with why, and the one thing that a person can do now to move it. */
export function FirstStop({ runway, products }: { runway: Runway; products: readonly Product[] }) {
  const { t, format, locale } = useWords();
  const { clock } = useEngine();
  const pageOf = useMovePage();
  const { first_stop: stop } = runway;
  if (stop === null)
    return (
      <Note icon="check" title={t('main.stop.none')} anchor="first-stop">
        <Text size="small">{t('main.stop.none_about')}</Text>
      </Note>
    );
  const page = pageOf(stop, products);
  const isSoon = isNear(new Date(stop.at).getTime(), clock.now().getTime());
  return (
    <Note
      state={isSoon ? 'magenta' : 'watch'}
      icon="flag"
      title={designPhrases(locale).firstStop(format.day(stop.at))}
      anchor="first-stop"
      actions={
        page === null ? null : (
          <Button label={t('main.stop.move')} size="small" kind="ink" href={page} anchor="move-stop" />
        )
      }
    >
      <Stack gap={4}>
        <Text>{stop.name}</Text>
        <Text size="small">{t(whys[stop.why])}</Text>
        <Text size="small">{stop.move.words}</Text>
      </Stack>
    </Note>
  );
}

const whys = {
  standing_approval_ends: 'main.why.standing_approval_ends',
  approvals_run_out: 'main.why.approvals_run_out',
  budget_runs_out: 'main.why.budget_runs_out',
  sign_in_lapses: 'main.why.sign_in_lapses',
  decision_waits: 'main.why.decision_waits',
} as const satisfies Record<NonNullable<Runway['first_stop']>['why'], string>;

/** The notices of what stopped, each with "Leave it until", and the standing approvals that paused. */
export function Stopped({
  product_id,
  standing,
}: {
  product_id: string | undefined;
  standing: StandingRead;
}) {
  const { t } = useWords();
  const go = useGo();
  const leftWords = useLeftWords();
  const read = useRead(
    'notification.list',
    {
      urgencies: ['stop'],
      is_open: true,
      limit: 20,
      ...(product_id === undefined ? {} : { product_id }),
    },
    { events: ['notice.*', 'runway.low', 'standing.*', 'handoff.*'] },
  );
  const noticed = read.state === 'ready' ? read.data.items.map(({ record }) => record.id) : [];
  // One whose notice stands here is not said twice.
  const paused =
    standing.state === 'ready'
      ? standing.items.filter((one) => one.state === 'paused' && !noticed.includes(one.id))
      : [];
  const isNothing = read.state === 'ready' && read.data.items.length === 0 && paused.length === 0;
  if (isNothing) return null;
  return (
    <Card title={t('main.stopped.title')} level={2} body="flush" anchor="stopped">
      <Reading read={read}>
        {({ items }) =>
          items.length === 0 ? null : (
            <List label={t('main.stopped.notices')}>
              {items.map((notice, index) => (
                <NoticeRow key={notice.id} notice={notice} last={index === items.length - 1} />
              ))}
            </List>
          )
        }
      </Reading>
      {paused.length === 0 ? null : (
        <List label={t('main.stopped.standing')}>
          {paused.map(({ id, sentence, paused: pause, left_until: left, product }, index) => (
            <ListRow
              key={id}
              anchor={`paused-${id}`}
              title={sentence}
              href={go.to('StandingApprovalDetail', { standing: id })}
              meta={product?.name}
              trail={<UrgencyMark urgency="stop" />}
              last={index === paused.length - 1}
            >
              <Stack gap={2}>
                <Text size="small">
                  {pause?.says ??
                    pause?.reason ??
                    t(pause?.by == null ? 'main.stopped.itself' : 'main.stopped.by_person')}
                </Text>
                {left === null ? null : (
                  <Text size="small" tone="dim">
                    {leftWords({ by: left.by, until: left.until, is_on: true })}
                  </Text>
                )}
              </Stack>
            </ListRow>
          ))}
        </List>
      )}
    </Card>
  );
}

/** Before the first one is given, every item waits for its own yes. */
export function Proposed({ standing }: { standing: StandingRead }) {
  const { t, format } = useWords();
  const go = useGo();
  if (standing.state !== 'ready') return null;
  const counts = standing.beside?.counts;
  if (counts === undefined) return null;
  const proposed = standing.items.filter(({ state }) => state === 'proposed');
  if (counts.active + counts.paused > 0) return null;
  return (
    <Card
      title={t('main.proposed.title')}
      level={2}
      edge="sea"
      anchor="proposed"
      footer={
        <Row>
          <Link href={go.to('StandingApprovals', {})}>{t('main.proposed.all')}</Link>
        </Row>
      }
    >
      <Stack gap={12}>
        <Text>{t('main.proposed.about')}</Text>
        {proposed.length === 0 ? null : (
          <List label={t('main.proposed.title')}>
            {proposed.map(({ id, sentence, product, ends_at }, index) => (
              <ListRow
                key={id}
                title={sentence}
                href={go.to('StandingApprovalDetail', { standing: id })}
                meta={[
                  ...(product === null ? [] : [product.name]),
                  t('main.proposed.until', { day: format.day(ends_at) }),
                ].join(separator)}
                last={index === proposed.length - 1}
              />
            ))}
          </List>
        )}
      </Stack>
    </Card>
  );
}
