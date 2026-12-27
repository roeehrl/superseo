/** What the platform decided by default, with Undo, and what it decides next, with when. 28 section 5. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { DecidedWithoutYou, RecordLink, useRecordAddress } from '@superseo/screens/records';
import { Button, Card, Heading, Link, List, ListRow, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { noonOf } from '../../Calendar/parts/days.ts';
import { separator } from './today.ts';

const { useRead, useGo } = screenHooks('Main');

/** The kinds of the records as a link to one names them. */
const tableOf = (kind: string): string => `${kind}s`;

/** How many of the next ones stand there at first. */
const first = 4;

const thens = {
  accept: 'main.decided.accept',
  apply: 'main.decided.apply',
  release: 'main.decided.release',
  write_without: 'main.decided.write_without',
} as const;

const tooks = {
  accept: 'main.decided.accepted',
  apply: 'main.decided.applied',
  release: 'main.decided.released',
  write_without: 'main.decided.wrote_without',
} as const;

export function Decided({
  since,
  from,
  product_id,
}: {
  /** The beginning of yesterday, as a moment and as a day. */
  since: string;
  from: string;
  product_id: string | undefined;
}) {
  const [isWhole, setWhole] = useState(false);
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
                {t('main.decided.none', { day: format.day(noonOf(from)) })}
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
                      {one.default_action === null || one.default_action === 'wait' ? null : (
                        <Text size="small">{t(tooks[one.default_action])}</Text>
                      )}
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
            const dated = items.filter(
              ({ answer_by, default_action }) => answer_by !== null && default_action !== 'wait',
            );
            const shown = isWhole ? dated : dated.slice(0, first);
            return dated.length === 0 ? null : (
              <Stack gap={8} anchor="decides-next">
                <Heading level={3}>{t('main.decided.next')}</Heading>
                <List label={t('main.decided.next')}>
                  {shown.map((one, index) => (
                    <ListRow
                      key={one.id}
                      anchor={`waits-${one.id}`}
                      title={one.title}
                      meta={[
                        ...(one.product === null ? [] : [one.product.name]),
                        ...(one.answer_by === null ? [] : [format.dateTime(one.answer_by)]),
                      ].join(separator)}
                      last={index === shown.length - 1}
                    >
                      <Stack gap={4}>
                        {one.default_action === null || one.default_action === 'wait' ? null : (
                          <Text size="small">{t(thens[one.default_action])}</Text>
                        )}
                        {addressOf(tableOf(one.record_kind), one.record_id) === null ? null : (
                          <RecordLink kind={tableOf(one.record_kind)} id={one.record_id}>
                            {t('main.decided.open')}
                          </RecordLink>
                        )}
                      </Stack>
                    </ListRow>
                  ))}
                </List>
                {shown.length === dated.length ? null : (
                  <Row wrap gap={8}>
                    <Text size="small" tone="dim">
                      {t('main.decided.part', { shown: shown.length, of: dated.length })}
                    </Text>
                    <Button
                      label={t('main.decided.whole')}
                      size="small"
                      anchor="decides-all"
                      onPress={() => setWhole(true)}
                    />
                  </Row>
                )}
              </Stack>
            );
          }}
        </Reading>
      </Stack>
    </Card>
  );
}
