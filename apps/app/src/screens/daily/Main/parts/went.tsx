/** What went out by itself, what has not left yet, what a person let go, and what was held for one. 28 section 7. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type Act, type ReadPages, useEveryPage } from '@superseo/screens/data';
import { type DataOf, type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { HeldForYou, RouteMark, WentOutByItself } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Card, Heading, Link, List, ListRow, ProductDot, productColor, Row, Stack, Text } from '@superseo/ui';
import { noonOf } from '../../Calendar/parts/days.ts';
import { type Standing, separator } from './today.ts';

const { useReadPages, useAct, useGo } = screenHooks('Main');

type Released = DataOf<'main', 'standing.release_list'>['items'][number];
type Stop = Act<unknown, InputOf<'main', 'approval.cancel'>>;
const events = ['standing.*', 'approval.*', 'placement.*'] as const;

/** Whether it was seen where it was posted. */
function useSeen() {
  const { t, format } = useWords();
  return (placement: Released['placement']): string => {
    if (placement === null) return t('main.went.no_place');
    if (placement.removed !== null)
      return t('main.went.removed', { at: format.dateTime(placement.removed.at) });
    return placement.seen_live_at === null
      ? t('main.went.not_seen')
      : t('main.went.seen', { at: format.dateTime(placement.seen_live_at) });
  };
}

function Left({ item, standing, last }: { item: Released; standing: Standing; last: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  const seenOf = useSeen();
  const { id, title, place, route, left_at, placement } = item;
  return (
    <ListRow
      anchor={`released-${id}`}
      title={title}
      last={last}
      href={
        placement === null
          ? go.to('ApprovalDetail', { approval: id })
          : go.to('Placements', { placement: placement.id })
      }
      meta={
        <Row wrap gap={8}>
          {route === null ? null : <RouteMark route={route} />}
          <Text size="small" tone="dim">
            {[
              ...(place === null ? [] : [place.name]),
              ...(left_at === null ? [] : [t('main.went.left', { at: format.dateTime(left_at) })]),
              seenOf(placement),
            ].join(separator)}
          </Text>
        </Row>
      }
    >
      <WentOutByItself standing={{ id: standing.id, name: standing.sentence }} />
    </ListRow>
  );
}

function NotYet({ item, standing, stop }: { item: Released; standing: Standing; stop: Stop }) {
  const { t, format } = useWords();
  const go = useGo();
  const { id, title, place, route, leaves_at } = item;
  return (
    <ListRow
      anchor={`leaves-${id}`}
      title={title}
      href={go.to('ApprovalDetail', { approval: id })}
      meta={
        <Row wrap gap={8}>
          {route === null ? null : <RouteMark route={route} />}
          <Text size="small" tone="magenta">
            {[
              leaves_at === null
                ? t('main.went.leaves_later')
                : t('main.went.leaves', { at: format.dateTime(leaves_at) }),
              ...(place === null ? [] : [place.name]),
            ].join(separator)}
          </Text>
        </Row>
      }
      trail={
        <ActButton
          act={stop}
          input={{ approval_id: id }}
          label={t('main.went.stop')}
          name={t('main.went.stop_one', { title })}
          size="small"
          icon="stop"
          anchor={`stop-${id}`}
          elsewhere
        />
      }
    >
      <Text size="small" tone="dim">
        {t('main.went.under', { standing: standing.sentence })}
      </Text>
    </ListRow>
  );
}

/** One standing approval: how much went out under it in all, and each item since yesterday. */
function Under({
  standing,
  since,
  from,
  place,
  stop,
}: {
  standing: Standing;
  since: string;
  from: string;
  /** The place of its product among all of them, which is its colour. */
  place: number | undefined;
  stop: Stop;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const of = { standing_approval_id: standing.id, limit: 20 };
  const left = useReadPages(
    'standing.release_list',
    { ...of, state: 'left', since },
    { events: [...events] },
  );
  const later = useReadPages(
    'standing.release_list',
    standing.leaves_later === 0 ? null : { ...of, state: 'leaves_later' },
    { events: [...events] },
  );
  const isQuiet = left.state === 'ready' && left.items.length === 0;
  const name =
    standing.product === null || standing.place === null
      ? standing.sentence
      : t('main.went.of', { product: standing.product.name, place: standing.place.name });
  return (
    <Stack gap={8} anchor={`under-${standing.id}`} label={name}>
      <Row wrap justify="spread" gap={8}>
        <Row gap={8}>
          {place === undefined ? null : <ProductDot color={productColor(place)} />}
          <Link size="small" weight={600} href={go.to('StandingApprovalDetail', { standing: standing.id })}>
            {name}
          </Link>
        </Row>
        <Text size="small" tone="dim">
          {[
            t('main.went.in_all', { count: standing.went_out.count }),
            ...(isQuiet ? [t('main.went.none_since', { day: format.day(noonOf(from)) })] : []),
          ].join(separator)}
        </Text>
      </Row>
      <ListReading read={later} empty={null}>
        {(items) => (
          <List label={t('main.went.later_under', { standing: standing.sentence })}>
            {items.map((item) => (
              <NotYet key={item.id} item={item} standing={standing} stop={stop} />
            ))}
          </List>
        )}
      </ListReading>
      <ListReading read={left} empty={null}>
        {(items) => (
          <List label={t('main.went.left_under', { standing: standing.sentence })}>
            {items.map((item, index) => (
              <Left key={item.id} item={item} standing={standing} last={index === items.length - 1} />
            ))}
          </List>
        )}
      </ListReading>
    </Stack>
  );
}

/** What a person approved, posted by their own hand, or merged. */
function ByAPerson({ product_id, from }: { product_id: string | undefined; from: string }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useReadPages(
    'placement.list',
    { posted_from: from, limit: 20, ...(product_id === undefined ? {} : { product_id }) },
    { events: ['placement.*'] },
  );
  return (
    <ListReading read={read} empty={null}>
      {(items) => {
        const own = items.filter(({ released }) => released.how !== 'standing');
        return own.length === 0 ? null : (
          <Stack gap={8} anchor="by-a-person">
            <Heading level={3}>{t('main.went.by_person')}</Heading>
            <List label={t('main.went.by_person')}>
              {own.map(({ id, title, place, route, posted_by, posted_at, state, product, clicks }, index) => (
                <ListRow
                  key={id}
                  anchor={`placement-${id}`}
                  title={title ?? place.name}
                  href={go.to('Placements', { placement: id })}
                  meta={
                    <Row wrap gap={8}>
                      <RouteMark route={route} />
                      <Text size="small" tone="dim">
                        {[
                          ...(product === null ? [] : [product.name]),
                          place.name,
                          format.dateTime(posted_at),
                          t(liveWords[state]),
                          ...(posted_by === null ? [] : [t('main.went.posted_by', { name: posted_by.name })]),
                          ...(clicks.value === null ? [] : [t('main.went.clicks', { count: clicks.value })]),
                        ].join(separator)}
                      </Text>
                    </Row>
                  }
                  last={index === own.length - 1}
                />
              ))}
            </List>
          </Stack>
        );
      }}
    </ListReading>
  );
}

const liveWords = {
  recorded: 'main.live.recorded',
  live: 'main.live.live',
  not_found: 'main.live.not_found',
  removed: 'main.live.removed',
} as const satisfies Record<DataOf<'main', 'placement.list'>['items'][number]['state'], string>;

/** Inside the scope of a standing approval, and still a request. */
function Held({ product_id }: { product_id: string | undefined }) {
  const { t } = useWords();
  const go = useGo();
  const read = useReadPages(
    'approval.list',
    { states: ['pending'], limit: 200, ...(product_id === undefined ? {} : { product_id }) },
    { events: ['approval.*'] },
  );
  useEveryPage(read);
  return (
    <ListReading read={read} empty={null}>
      {(items) => {
        const held = items.filter(({ waits }) => waits?.held_under != null);
        return held.length === 0 ? null : (
          <Stack gap={8} anchor="held-for-you">
            <Heading level={3}>{t('main.went.held')}</Heading>
            <List label={t('main.went.held')}>
              {held.map(({ id, title, waits }, index) => (
                <ListRow
                  key={id}
                  anchor={`held-${id}`}
                  title={title}
                  href={go.to('ApprovalDetail', { approval: id })}
                  last={index === held.length - 1}
                >
                  <HeldForYou
                    why={
                      waits?.because === 'never_standing'
                        ? t('main.because.never_standing')
                        : (waits?.says ?? '')
                    }
                  />
                </ListRow>
              ))}
            </List>
          </Stack>
        );
      }}
    </ListReading>
  );
}

export function WentOut({
  standing,
  since,
  from,
  products,
  product_id,
}: {
  products: readonly Product[];
  standing: ReadPages<DataOf<'main', 'standing.list'>>;
  /** The beginning of yesterday, as a moment and as a day. */
  since: string;
  from: string;
  product_id: string | undefined;
}) {
  const { t } = useWords();
  const go = useGo();
  const stop = useAct('approval.cancel', {
    refresh: ['standing.release_list', 'standing.list', 'approval.list', 'queue.get'],
  });
  return (
    <Card
      title={t('main.went.title')}
      level={2}
      edge="sea"
      note={t('main.went.note')}
      anchor="went-out"
      footer={
        <Row wrap gap={12} align="center">
          <Link href={go.to('StandingApprovals', {})} anchor="all-by-itself">
            {t('main.went.all')}
          </Link>
          <Text size="small" tone="faint" aria-hidden>
            {'·'}
          </Text>
          <Link href={go.to('Placements', {})}>{t('main.went.placements')}</Link>
        </Row>
      }
    >
      <Stack gap={20}>
        <ActAnswer act={stop} label={t('main.went.stop')} done={t('main.went.stopped')} />
        <ListReading read={standing} empty={<Text tone="dim">{t('main.went.no_standing')}</Text>}>
          {(items) => {
            const working = items.filter(({ state }) => state === 'active' || state === 'paused');
            return working.length === 0 ? (
              <Text tone="dim">{t('main.went.no_standing')}</Text>
            ) : (
              <Stack gap={20}>
                {working.map((one) => (
                  <Under
                    key={one.id}
                    standing={one}
                    since={since}
                    from={from}
                    place={products.find(({ id }) => id === one.product_id)?.place}
                    stop={stop}
                  />
                ))}
              </Stack>
            );
          }}
        </ListReading>
        <ByAPerson product_id={product_id} from={from} />
        <Held product_id={product_id} />
      </Stack>
    </Card>
  );
}
