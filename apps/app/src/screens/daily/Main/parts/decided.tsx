/** What the platform decided by default, with Undo, and what it decides next, with when. 28 section 5. */
import { ListReading } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { DecidedWithoutYou } from '@superseo/screens/records';
import type { Product } from '@superseo/screens/shell';
import { Button, Card, Heading, Link, List, ListRow, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { noonOf } from '../../Calendar/parts/days.ts';
import { separator } from './today.ts';

const { useReadPages, useGo } = screenHooks('Main');

type Decision = DataOf<'main', 'decision.list'>['items'][number];

/** Explicit link target for every `decisionRecordKindSchema` value. */
function decisionHref(
  decision: Decision,
  products: readonly Product[],
  go: ReturnType<typeof useGo>,
): string | null {
  const key = products.find(({ id }) => id === decision.product_id)?.key;
  switch (decision.record_kind) {
    case 'plan_item':
      return key === undefined ? null : go.to('ProductPlan', { product: key, item: decision.record_id });
    case 'campaign':
      return key === undefined ? null : go.to('Campaign', { product: key, campaign: decision.record_id });
    case 'audience':
      return key === undefined ? null : go.to('ProductProfile', { product: key });
    case 'product_profile':
      return key === undefined ? null : go.to('ProductProfile', { product: key });
    case 'prompt_set':
      return key === undefined ? null : go.to('ProductAIAnswers', { product: key });
    case 'revision':
      return go.to('Revision', { revision: decision.record_id });
    case 'org_lesson':
      return go.to('Lessons', { lesson: decision.record_id });
  }
}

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
  products,
}: {
  /** The beginning of yesterday, as a moment and as a day. */
  since: string;
  from: string;
  product_id: string | undefined;
  products: readonly Product[];
}) {
  const [isWhole, setWhole] = useState(false);
  const { t, format } = useWords();
  const go = useGo();
  const of = product_id === undefined ? {} : { product_id };
  const events = ['decision.*', 'insight.*', 'plan_item.*', 'lesson.*'] as const;
  const taken = useReadPages(
    'decision.list',
    { ...of, state: 'decided_by_default', defaulted_since: since, limit: 50 },
    { events: [...events] },
  );
  useEveryPage(taken);
  const next = useReadPages('decision.list', { ...of, state: 'waiting', limit: 50 }, { events: [...events] });
  useEveryPage(next);
  return (
    <Card
      title={t('main.decided.title')}
      level={2}
      anchor="decided"
      footer={<Link href={go.to('WeeklyReview', {})}>{t('main.weekly_review')}</Link>}
    >
      <Stack gap={16}>
        <ListReading
          read={taken}
          empty={
            <Text size="small" tone="dim">
              {t('main.decided.none', { day: format.day(noonOf(from)) })}
            </Text>
          }
        >
          {(items) => (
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
                    {one.record_kind !== 'plan_item' ? (
                      <Text size="small">
                        {one.default_action === null || one.default_action === 'wait'
                          ? one.says
                          : t(tooks[one.default_action])}
                      </Text>
                    ) : null}
                    {one.defaulted_at === null ? null : (
                      <DecidedWithoutYou
                        planItem={one.record_kind === 'plan_item'}
                        decision={{ id: one.id, at: one.defaulted_at, can_undo: one.can_undo }}
                      />
                    )}
                  </Stack>
                </ListRow>
              ))}
            </List>
          )}
        </ListReading>
        <ListReading read={next} empty={null}>
          {(items) => {
            const dated = items.filter(
              ({ answer_by, default_action }) => answer_by !== null && default_action !== 'wait',
            );
            const shown = isWhole ? dated : dated.slice(0, first);
            return dated.length === 0 ? null : (
              <Stack gap={8} anchor="decides-next">
                <Heading level={3}>{t('main.decided.next')}</Heading>
                <List label={t('main.decided.next')}>
                  {shown.map((one, index) => {
                    const href = decisionHref(one, products, go);
                    return (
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
                          {href === null ? null : <Link href={href}>{t('main.decided.open')}</Link>}
                        </Stack>
                      </ListRow>
                    );
                  })}
                </List>
                {shown.length === dated.length ? null : (
                  <Row wrap gap={8}>
                    <Text size="small" tone="dim">
                      {t('main.decided.part', {
                        shown: format.number(shown.length),
                        of: format.number(dated.length),
                      })}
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
        </ListReading>
      </Stack>
    </Card>
  );
}
