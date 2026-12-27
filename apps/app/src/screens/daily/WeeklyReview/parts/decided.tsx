/** 3. What was decided without a person in the week, with Undo while it can be, and what is decided next. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Empty, List, ListRow, Row, SectionHead, Stack, Tag, Text } from '@superseo/ui';
import { ProductName, refresh, useProductOf, useSome, type Week } from './week.tsx';

const { useReadPages, useAct, useGo } = screenHooks('WeeklyReview');

type Decision = DataOf<'main', 'decision.list'>['items'][number];

const kindWords = {
  plan_item: 'weeklyReview.decided.kind.plan_item',
  campaign: 'weeklyReview.decided.kind.campaign',
  audience: 'weeklyReview.decided.kind.audience',
  revision: 'weeklyReview.decided.kind.revision',
  org_lesson: 'weeklyReview.decided.kind.org_lesson',
  prompt_set: 'weeklyReview.decided.kind.prompt_set',
  product_profile: 'weeklyReview.decided.kind.product_profile',
} as const satisfies Record<Decision['record_kind'], string>;

const hourMs = 3_600_000;

/** Its record, where this page may open one. */
function useRecord(): (one: Decision) => string | undefined {
  const go = useGo();
  const productOf = useProductOf();
  return ({ record_kind, record_id, product_id }) => {
    const product = productOf(product_id)?.key;
    if (record_kind === 'revision') return go.to('Revision', { revision: record_id });
    if (record_kind === 'org_lesson') return go.to('Lessons', { lesson: record_id });
    if (product === undefined) return undefined;
    if (record_kind === 'plan_item') return go.to('ProductPlan', { product, item: record_id });
    return record_kind === 'product_profile' ? go.to('ProductProfile', { product }) : undefined;
  };
}

function OpenIt({ one }: { one: Decision }) {
  const { t } = useWords();
  const href = useRecord()(one);
  return href === undefined ? null : (
    <Button
      label={t('weeklyReview.decided.open')}
      name={t('weeklyReview.decided.open_name', { name: one.title })}
      size="small"
      kind="ghost"
      href={href}
    />
  );
}

function About({ one }: { one: Decision }) {
  const { t } = useWords();
  return (
    <Row wrap gap={8}>
      <ProductName id={one.product_id} />
      <Tag>{t(kindWords[one.record_kind])}</Tag>
    </Row>
  );
}

function Next() {
  const { t, format } = useWords();
  const read = useReadPages(
    'decision.list',
    { state: 'waiting', limit: 20 },
    { events: ['decision.*', 'plan_item.*', 'revision.*', 'lesson.*'] },
  );
  const title = t('weeklyReview.decided.next');
  // Only items the platform actually decides by itself belong under this heading.
  const those = read.items.filter(
    ({ answer_by, default_action }) =>
      answer_by !== null && default_action !== null && default_action !== 'wait',
  );
  if (read.state === 'ready' && those.length === 0 && !read.hasMore) return null;
  return (
    <Card title={title} body="flush" anchor="decided-next">
      <ListReading read={read} empty={null}>
        {() =>
          those.length === 0 ? null : (
            <List label={title}>
              {those.map((one, at) => (
                <ListRow
                  key={one.id}
                  title={one.title}
                  top
                  last={at === those.length - 1}
                  meta={<About one={one} />}
                  lead={
                    <Text size="small" tone="dim">
                      {one.answer_by === null ? '' : format.dateTime(one.answer_by)}
                    </Text>
                  }
                  trail={<OpenIt one={one} />}
                >
                  <Text size="small">{one.says}</Text>
                </ListRow>
              ))}
            </List>
          )
        }
      </ListReading>
    </Card>
  );
}

export function Decided({ week }: { week: Week }) {
  const { t, format } = useWords();
  const undo = useAct('decision.undo', { refresh: [...refresh, 'decision.list'] });
  const { items, default_wait_hours } = week.decided_without;
  const { shown, more } = useSome(items, 10);
  const title = t('weeklyReview.decided.title');
  return (
    <Stack gap={12}>
      <SectionHead title={title} index="03" />
      {items.length === 0 ? (
        <Card label={title}>
          <Empty icon="history">{t('weeklyReview.decided.none')}</Empty>
        </Card>
      ) : (
        <>
          <Text tone="dim">
            {t('weeklyReview.decided.about', { hours: format.duration(default_wait_hours * hourMs) })}
          </Text>
          <Card label={title} body="flush">
            <List label={title}>
              {shown.map((one, at) => (
                <ListRow
                  key={one.id}
                  title={one.title}
                  anchor={`decided-${one.id}`}
                  top
                  last={at === shown.length - 1}
                  meta={<About one={one} />}
                  trail={
                    <Row wrap>
                      <OpenIt one={one} />
                      {one.can_undo ? (
                        <ActButton
                          act={undo}
                          input={{ decision_id: one.id }}
                          label={t('weeklyReview.decided.undo')}
                          name={t('weeklyReview.decided.undo_name', { name: one.title })}
                          icon="history"
                          size="small"
                          anchor={`undo-${one.id}`}
                          elsewhere
                        />
                      ) : (
                        <Text size="small" tone="dim">
                          {t('weeklyReview.decided.closed')}
                        </Text>
                      )}
                    </Row>
                  }
                >
                  <Text size="small">
                    {[
                      ...(one.defaulted_at === null ? [] : [format.dateTime(one.defaulted_at)]),
                      one.says,
                    ].join(' · ')}
                  </Text>
                </ListRow>
              ))}
            </List>
            {more}
          </Card>
        </>
      )}
      <ActAnswer act={undo} label={t('weeklyReview.decided.undo')} done={t('weeklyReview.decided.undone')} />
      <Next />
    </Stack>
  );
}
