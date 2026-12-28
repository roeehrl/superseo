/** What went out by itself since yesterday, whether it was seen live, and what was held for the person. 28 section 7. */
import { designPhrases } from '@superseo/i18n';
import { ListReading, Reading } from '@superseo/screens/answer';
import { type Read, useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Badge, Card, Link, List, ListRow, ProductDot, productColor, Row, Stack, Text } from '@superseo/ui';
import { noonOf, productOf, type Standings, separator } from './today.ts';

const { useRead, useReadPages, useGo } = screenHooks('PhoneToday');

type Standing = Standings['items'][number];
type Released = DataOf<'main', 'standing.release_list'>['items'][number];
const events = ['standing.*', 'approval.*', 'placement.*'] as const;

/** Whether it was seen where it was posted. Never a result that nobody read. */
function useSeen() {
  const { t, format } = useWords();
  return (placement: Released['placement']): string => {
    if (placement === null) return t('phoneToday.went.no_place');
    if (placement.removed !== null)
      return t('phoneToday.went.removed', { at: format.dateTime(placement.removed.at) });
    return placement.seen_live_at === null
      ? t('phoneToday.went.not_live')
      : t('phoneToday.went.live', { at: format.dateTime(placement.seen_live_at) });
  };
}

/** One place: how many went there since yesterday, and the latest with whether each was seen live. */
function ToOnePlace({
  standing,
  since,
  place,
}: {
  standing: Standing;
  since: string;
  /** The place of its product among all of them, which is its colour. */
  place: number | undefined;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const seenOf = useSeen();
  const read = useReadPages(
    'standing.release_list',
    { standing_approval_id: standing.id, state: 'left', since, limit: 5 },
    { events: [...events] },
  );
  const name = standing.place?.name ?? standing.sentence;
  const isMore = read.state === 'ready' && read.hasMore;
  return (
    <Stack gap={4} anchor={`under-${standing.id}`} label={name}>
      <Row wrap gap={8}>
        {place === undefined ? null : <ProductDot color={productColor(place)} />}
        <Link size="small" weight={600} href={go.to('StandingApprovalDetail', { standing: standing.id })}>
          {name}
        </Link>
        {read.state === 'ready' ? (
          <Badge>{`${format.number(read.items.length)}${isMore ? '+' : ''}`}</Badge>
        ) : null}
        {standing.leaves_later === 0 ? null : (
          <Text size="small" tone="dim">
            {t('phoneToday.went.later', { count: standing.leaves_later })}
          </Text>
        )}
      </Row>
      <ListReading read={read} empty={null}>
        {(items) => (
          <List label={name}>
            {items.map(({ id, title, route, left_at, placement }, index) => (
              <ListRow
                key={id}
                anchor={`released-${id}`}
                title={title}
                last={index === items.length - 1}
                href={
                  placement === null
                    ? go.to('PhoneApproval', { approval: id })
                    : go.to('Placements', { placement: placement.id })
                }
                meta={
                  <Row wrap gap={8}>
                    {route === null ? null : <RouteMark route={route} />}
                    <Text size="small" tone="dim">
                      {[
                        ...(left_at === null
                          ? []
                          : [t('phoneToday.went.left', { at: format.dateTime(left_at) })]),
                        seenOf(placement),
                      ].join(separator)}
                    </Text>
                  </Row>
                }
              />
            ))}
          </List>
        )}
      </ListReading>
    </Stack>
  );
}

/** Inside a scope, and still a request: how many, and each with why. */
function Held() {
  const { t, locale } = useWords();
  const go = useGo();
  const read = useReadPages('approval.list', { states: ['pending'], limit: 200 }, { events: ['approval.*'] });
  const areAll = useEveryPage(read);
  return (
    <ListReading read={read} empty={null}>
      {(items) => {
        const held = items.filter(({ waits }) => waits?.held_under != null);
        return held.length === 0 || !areAll ? null : (
          <Stack gap={4} anchor="held-for-you" label={designPhrases(locale).heldForYou}>
            <Text weight={600}>{t('phoneToday.held', { count: held.length })}</Text>
            <Text size="small" tone="dim">
              {t('phoneToday.held.about')}
            </Text>
            <List label={designPhrases(locale).heldForYou}>
              {held.map(({ id, title, waits }, index) => (
                <ListRow
                  key={id}
                  anchor={`held-${id}`}
                  title={title}
                  href={go.to('PhoneApproval', { approval: id })}
                  meta={waits?.says}
                  last={index === held.length - 1}
                />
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
}: {
  standing: Read<Standings>;
  /** The beginning of yesterday, as a moment and as a day. */
  since: string;
  from: string;
  products: readonly Product[];
}) {
  const { t, format, locale } = useWords();
  const go = useGo();
  const posts = useRead(
    'placement.list',
    { released: 'standing', posted_from: from, limit: 1 },
    { events: ['placement.*'] },
  );
  const day = format.day(noonOf(from));
  return (
    <Card
      title={designPhrases(locale).wentOutByItself}
      level={2}
      note={t('phoneToday.went.since', { day })}
      anchor="went-out"
      footer={<Link href={go.to('StandingApprovals', {})}>{t('phoneToday.went.standing')}</Link>}
    >
      <Reading read={posts}>
        {({ summary }) =>
          summary === null || summary.total === 0 ? null : (
            <Text size="small">
              {t('phoneToday.went.posts', { count: summary.total, live: summary.live })}
            </Text>
          )
        }
      </Reading>
      <Reading read={standing}>
        {({ items }) => {
          // One that let nothing go since then is not asked for its items.
          const at = new Date(since).getTime();
          const worked = items.filter(
            ({ went_out, leaves_later }) =>
              leaves_later > 0 || (went_out.last_at !== null && new Date(went_out.last_at).getTime() >= at),
          );
          return worked.length === 0 ? (
            <Text size="small" tone="dim">
              {t('phoneToday.went.none', { day })}
            </Text>
          ) : (
            <Stack gap={16}>
              {worked.map((one) => (
                <ToOnePlace
                  key={one.id}
                  standing={one}
                  since={since}
                  place={productOf(products, one.product_id)?.place}
                />
              ))}
            </Stack>
          );
        }}
      </Reading>
      <Held />
    </Card>
  );
}
