/** The last items that left by themselves, each with its standing approval. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { WentOutByItself } from '@superseo/screens/records';
import { Card, Empty, Link, List, ListRow, Stack, Text } from '@superseo/ui';
import { type Standing, slash, useNameOf } from './standing.ts';

const { useRead, useGo } = screenHooks('StandingApprovals');

/** The ones whose last items are shown: those that let something out last. */
const most = 4;

function Under({ one }: { one: Standing }) {
  const { t, format } = useWords();
  const go = useGo();
  const name = useNameOf()(one);
  const read = useRead(
    'standing.release_list',
    { standing_approval_id: one.id, state: 'left', limit: 3 },
    { events: ['standing.released', 'approval.*', 'placement.*'] },
  );
  return (
    <Stack gap={4}>
      <WentOutByItself standing={{ id: one.id, name }} />
      <Reading read={read}>
        {({ items }) => (
          <List label={t('standingApprovals.out.under', { name })}>
            {items.map(({ id, title, left_at, placement }, at) => (
              <ListRow
                key={id}
                title={title}
                {...(placement === null ? {} : { href: go.to('Placements', { placement: placement.id }) })}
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
              />
            ))}
          </List>
        )}
      </Reading>
    </Stack>
  );
}

export function WentOut({ items }: { items: readonly Standing[] }) {
  const { t } = useWords();
  const go = useGo();
  const those = items
    .filter(({ went_out }) => went_out.last_at !== null)
    .sort((a, b) => (b.went_out.last_at ?? '').localeCompare(a.went_out.last_at ?? ''))
    .slice(0, most);
  return (
    <Card
      title={t('standingApprovals.out.title')}
      level={2}
      anchor="went-out"
      actions={<Link href={go.to('Placements')}>{t('standingApprovals.out.all')}</Link>}
    >
      {those.length === 0 ? (
        <Empty icon="send">{t('standingApprovals.out.none')}</Empty>
      ) : (
        <Stack>
          <Text tone="dim">{t('standingApprovals.out.about')}</Text>
          {those.map((one) => (
            <Under key={one.id} one={one} />
          ))}
        </Stack>
      )}
    </Card>
  );
}
