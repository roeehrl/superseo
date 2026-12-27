/** The latest that went out: where, how, whether it was seen live, and its clicks. Chapter 18b section 6.7. */
import { ListReading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { RouteMark } from '@superseo/screens/records';
import { type Product, useProducts } from '@superseo/screens/shell';
import { Card, Empty, Link, List, ListRow, Mono, ProductDot, productColor, Row, Text } from '@superseo/ui';
import { separator } from './status.ts';

const { useReadPages, useGo } = screenHooks('PhoneStatus');

type Placement = DataOf<'main', 'placement.list'>['items'][number];

const hows = {
  standing: 'phoneStatus.went.standing',
  item: 'phoneStatus.went.item',
  by_hand: 'phoneStatus.went.by_hand',
  pull_request: 'phoneStatus.went.pull_request',
  open_form: 'phoneStatus.went.open_form',
} as const satisfies Record<Placement['released']['how'], string>;
const whyNone = {
  no_link: 'phoneStatus.went.no_link',
  not_connected: 'phoneStatus.went.not_connected',
  not_read: 'phoneStatus.went.not_read',
} as const satisfies Record<NonNullable<Placement['clicks']['why_none']>, string>;

function useSaid() {
  const { t, format } = useWords();
  return {
    live({ state, live_verified_at: at }: Placement): string {
      if (state === 'removed') return t('phoneStatus.went.removed');
      if (state === 'not_found') return t('phoneStatus.went.not_found');
      return at === null
        ? t('phoneStatus.went.not_live')
        : t('phoneStatus.went.live', { at: format.dateTime(at) });
    },
    /** What was not seen live has no result yet, and never a zero. */
    clicks({ clicks: { value, why_none }, live_verified_at }: Placement): string {
      if (value === null) return t(why_none === null ? 'phoneStatus.went.no_clicks' : whyNone[why_none]);
      return value === 0 && live_verified_at === null
        ? t('phoneStatus.went.no_clicks')
        : t('phoneStatus.went.clicks', { count: value });
    },
  };
}

function One({ item, product, last }: { item: Placement; product: Product | undefined; last: boolean }) {
  const { t } = useWords();
  const go = useGo();
  const said = useSaid();
  const { id, title, place, route, released, clicks } = item;
  return (
    <ListRow
      anchor={`placement-${id}`}
      title={title ?? place.name}
      last={last}
      href={go.to('Placements', { placement: id })}
      {...(product === undefined ? {} : { lead: <ProductDot color={productColor(product.place)} /> })}
      meta={
        <Row wrap gap={8}>
          <RouteMark route={route} />
          <Text size="small" tone="dim">
            {[...(title === null ? [] : [place.name]), t(hows[released.how]), said.live(item)].join(
              separator,
            )}
          </Text>
        </Row>
      }
    >
      <Mono size="tiny" tone={clicks.value === null || clicks.value === 0 ? 'faint' : 'ink'}>
        {said.clicks(item)}
      </Mono>
    </ListRow>
  );
}

export function WentOut() {
  const { t } = useWords();
  const go = useGo();
  const products = useProducts();
  const all = products.state === 'ready' ? products.data.items : [];
  const read = useReadPages('placement.list', { limit: 5 }, { events: ['placement.*'] });
  return (
    <Card
      title={t('phoneStatus.went.title')}
      level={2}
      body="flush"
      anchor="went-out"
      footer={
        <Link href={go.to('Placements', {})} anchor="all-placements">
          {t('phoneStatus.went.all')}
        </Link>
      }
    >
      <ListReading read={read} empty={<Empty icon="send">{t('phoneStatus.went.none')}</Empty>}>
        {(items) => (
          <List label={t('phoneStatus.went.title')}>
            {items.map((item, index) => (
              <One
                key={item.id}
                item={item}
                product={all.find(({ id }) => id === item.product?.id)}
                last={index === items.length - 1}
              />
            ))}
          </List>
        )}
      </ListReading>
    </Card>
  );
}
