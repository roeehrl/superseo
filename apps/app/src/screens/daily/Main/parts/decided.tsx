/** What the platform decided by default, with Undo, and what it decides next, with when. 28 section 5. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { DecidedWithoutYou, RecordLink, useRecordAddress } from '@superseo/screens/records';
import { Card, Heading, Link, List, ListRow, Stack, Text } from '@superseo/ui';
import { separator } from './today.ts';

const { useRead, useGo } = screenHooks('Main');

/** The kinds of the records as a link to one names them. */
const tableOf = (kind: string): string => `${kind}s`;

export function Decided({ since, product_id }: { since: string; product_id: string | undefined }) {
  const { t, format } = useWords();
  const go = useGo();
  const addressOf = useRecordAddress();
  const of = product_id === undefined ? {} : { product_id };
  const events = ['decision.*', 'insight.*', 'plan_item.*', 'lesson.*'] as const;
  const taken = useRead(
    'decision.list',
    { ...of, state: 'decided_by_default', defaulted_since: since, limit: 50 },
    { events: [...events] },
  );
  const next = useRead('decision.list', { ...of, state: 'waiting', limit: 50 }, { events: [...events] });
  return (
    <Card
      title={t('main.decided.title')}
      level={2}
      anchor="decided"
      footer={<Link href={go.to('WeeklyReview', {})}>{t('main.weekly_review')}</Link>}
    >
      <Stack gap={16}>
        <Reading read={taken}>
          {({ items }) =>
            items.length === 0 ? (
              <Text size="small" tone="dim">
                {t('main.decided.none', { day: format.day(since) })}
              </Text>
            ) : (
              <List label={t('main.decided.taken')}>
                {items.map((one, index) => (
                  <ListRow
                    key={one.id}
                    anchor={`decided-${one.id}`}
                    title={one.title}
                    meta={one.product?.name}
                    last={index === items.length - 1}
                  >
                    <Stack gap={4}>
                      <Text size="small">{one.says}</Text>
                      {one.defaulted_at === null ? null : (
                        <DecidedWithoutYou
                          decision={{ id: one.id, at: one.defaulted_at, can_undo: one.can_undo }}
                        />
                      )}
                    </Stack>
                  </ListRow>
                ))}
              </List>
            )
          }
        </Reading>
        <Reading read={next}>
          {({ items }) => {
            const dated = items.filter(({ answer_by }) => answer_by !== null);
            return dated.length === 0 ? null : (
              <Stack gap={8} anchor="decides-next">
                <Heading level={3}>{t('main.decided.next')}</Heading>
                <List label={t('main.decided.next')}>
                  {dated.map((one, index) => (
                    <ListRow
                      key={one.id}
                      anchor={`waits-${one.id}`}
                      title={one.title}
                      meta={[
                        ...(one.product === null ? [] : [one.product.name]),
                        ...(one.answer_by === null ? [] : [format.dateTime(one.answer_by)]),
                      ].join(separator)}
                      last={index === dated.length - 1}
                    >
                      <Stack gap={4}>
                        <Text size="small">{one.says}</Text>
                        {addressOf(tableOf(one.record_kind), one.record_id) === null ? null : (
                          <RecordLink kind={tableOf(one.record_kind)} id={one.record_id}>
                            {t('main.decided.open')}
                          </RecordLink>
                        )}
                      </Stack>
                    </ListRow>
                  ))}
                </List>
              </Stack>
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}
