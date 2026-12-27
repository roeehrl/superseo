/** The last items that left by themselves, each with its standing approval, across all states. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { WentOutByItself } from '@superseo/screens/records';
import { Card, Empty, Link, List, ListRow, Stack, Text } from '@superseo/ui';
import { slash } from './standing.ts';

const { useRead, useGo } = screenHooks('StandingApprovals');

const most = 10;

export function WentOut({ productId }: { productId: string | undefined }) {
  const { t, format } = useWords();
  const go = useGo();
  const read = useRead(
    'standing.release_list',
    { state: 'left', limit: most, ...(productId === undefined ? {} : { product_id: productId }) },
    { events: ['standing.released', 'approval.*', 'placement.*'] },
  );
  return (
    <Card
      title={t('standingApprovals.out.title')}
      level={2}
      anchor="went-out"
      actions={<Link href={go.to('Placements')}>{t('standingApprovals.out.all')}</Link>}
    >
      <Reading read={read}>
        {({ items }) =>
          items.length === 0 ? (
            <Empty icon="send">{t('standingApprovals.out.none')}</Empty>
          ) : (
            <Stack gap={8}>
              <Text tone="dim">{t('standingApprovals.out.about')}</Text>
              <List label={t('standingApprovals.out.title')}>
                {items.map(({ id, title, left_at, placement, standing_approval: standing }, at) => (
                  <ListRow
                    key={id}
                    title={title}
                    {...(placement === null
                      ? {}
                      : { href: go.to('Placements', { placement: placement.id }) })}
                    last={at === items.length - 1}
                    top
                    meta={
                      <Text size="small" tone="dim">
                        {[
                          ...(left_at === null
                            ? []
                            : [t('standingApprovals.out.left', { at: format.dateTime(left_at) })]),
                          ...(placement === null
                            ? []
                            : placement.removed !== null
                              ? [
                                  t('standingApprovals.out.removed', {
                                    at: format.dateTime(placement.removed.at),
                                  }),
                                ]
                              : placement.seen_live_at === null
                                ? []
                                : [
                                    t('standingApprovals.out.seen', {
                                      at: format.dateTime(placement.seen_live_at),
                                    }),
                                  ]),
                        ].join(slash)}
                      </Text>
                    }
                  >
                    {standing === null ? null : (
                      <WentOutByItself standing={{ id: standing.id, name: standing.sentence }} />
                    )}
                  </ListRow>
                ))}
              </List>
            </Stack>
          )
        }
      </Reading>
    </Card>
  );
}
