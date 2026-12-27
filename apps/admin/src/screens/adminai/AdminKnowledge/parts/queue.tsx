/** Review queue card, origin summary and holdings distribution for AdminKnowledge. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Badge,
  Card,
  Chip,
  Col,
  Empty,
  HBar,
  Icon,
  List,
  ListRow,
  Row,
  Segments,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import {
  allProductTypes,
  type KnowledgeList,
  kindWords,
  productTypeWords,
  type ReviewList,
  researchKindWords,
  sourceWords,
} from './types.ts';

const { useParams } = screenHooks('AdminKnowledge');

export function QueueCard({
  read,
  waitingCounts,
  nextResearch,
  selectedId,
  sourceFilter,
}: {
  read: ReadPages<ReviewList>;
  waitingCounts: ReviewList['waiting'] | null;
  nextResearch: ReviewList['next_research'];
  selectedId: string | null;
  sourceFilter: 'all' | 'research' | 'results' | 'dated';
}) {
  const { t, format } = useWords();
  const [, setParams] = useParams();

  const emptyMessage =
    nextResearch === null
      ? t('adminKnowledge.queue.empty_no_schedule')
      : `${t('adminKnowledge.queue.empty')} ${t('adminKnowledge.queue.empty_next', {
          kind: t(researchKindWords[nextResearch.kind]),
          at: format.dateTime(nextResearch.at),
        })}`;

  return (
    <Card
      title={t('adminKnowledge.queue.title')}
      level={2}
      actions={
        waitingCounts === null ? (
          <Badge>—</Badge>
        ) : (
          <Badge hot={waitingCounts.all > 0}>{format.number(waitingCounts.all)}</Badge>
        )
      }
      anchor="queue"
    >
      <Stack gap={12}>
        <Segments
          label={t('adminKnowledge.source.label')}
          value={sourceFilter}
          onChange={(source) => setParams({ source })}
          options={[
            {
              value: 'all',
              label: t(sourceWords.all),
              ...(waitingCounts === null ? {} : { count: format.number(waitingCounts.all) }),
              anchor: 'source-filter-all',
            },
            {
              value: 'research',
              label: t(sourceWords.research),
              ...(waitingCounts === null ? {} : { count: format.number(waitingCounts.research) }),
              anchor: 'source-filter-research',
            },
            {
              value: 'results',
              label: t(sourceWords.results),
              ...(waitingCounts === null ? {} : { count: format.number(waitingCounts.results) }),
              anchor: 'source-filter-results',
            },
            {
              value: 'dated',
              label: t(sourceWords.dated),
              ...(waitingCounts === null ? {} : { count: format.number(waitingCounts.dated) }),
              anchor: 'source-filter-dated',
            },
          ]}
        />

        <ListReading read={read} empty={<Empty icon="library">{emptyMessage}</Empty>}>
          {(items) => (
            <List label={t('adminKnowledge.queue.title')}>
              {items.map((proposal, index) => (
                <ListRow
                  key={proposal.id}
                  anchor={`proposal-${proposal.id}`}
                  title={proposal.title}
                  selected={selectedId === proposal.id}
                  last={index === items.length - 1}
                  onPress={() => setParams({ proposal: proposal.id })}
                  meta={
                    <Col gap={4}>
                      <Text size="small" tone="dim">
                        {proposal.evidence.sources > 0
                          ? t('adminKnowledge.queue.meta', {
                              sources: proposal.evidence.sources,
                              hours: proposal.waited_hours,
                            })
                          : t('adminKnowledge.queue.meta_no_sources', { hours: proposal.waited_hours })}
                      </Text>
                      <Row wrap gap={6}>
                        <Tag>{t(kindWords[proposal.kind])}</Tag>
                        {proposal.source === 'admin' ? <Tag look="land">{t(sourceWords.admin)}</Tag> : null}
                        {proposal.comparison_won === true ? (
                          <Chip state="fair">{t('adminKnowledge.queue.won')}</Chip>
                        ) : proposal.comparison_won === false ? (
                          <Chip state="foul">{t('adminKnowledge.queue.lost')}</Chip>
                        ) : proposal.needs_comparison ? (
                          <Chip state="watch">{t('adminKnowledge.queue.needs_eval')}</Chip>
                        ) : null}
                      </Row>
                    </Col>
                  }
                />
              ))}
            </List>
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}

export function OriginsCard({
  waitingCounts,
  nextResearch,
}: {
  waitingCounts: ReviewList['waiting'] | null;
  nextResearch: ReviewList['next_research'];
}) {
  const { t, format } = useWords();
  const countOrDash = (n: number | undefined) => (n === undefined ? '—' : format.number(n));
  return (
    <Card
      title={t('adminKnowledge.origins.title')}
      level={3}
      footer={
        nextResearch === null
          ? undefined
          : t('adminKnowledge.origins.next', {
              kind: t(researchKindWords[nextResearch.kind]),
              at: format.dateTime(nextResearch.at),
            })
      }
    >
      <List label={t('adminKnowledge.origins.title')}>
        <ListRow
          lead={<Icon name="search" size={14} tone="dim" />}
          title={t('adminKnowledge.origins.research')}
          meta={
            <Row wrap gap={8}>
              <Text size="small" tone="dim">
                {t('adminKnowledge.origins.research_note')}
              </Text>
              <Badge>{countOrDash(waitingCounts?.research)}</Badge>
            </Row>
          }
        />
        <ListRow
          lead={<Icon name="trend" size={14} tone="dim" />}
          title={t('adminKnowledge.origins.results')}
          meta={
            <Row wrap gap={8}>
              <Text size="small" tone="dim">
                {t('adminKnowledge.origins.results_note')}
              </Text>
              <Badge>{countOrDash(waitingCounts?.results)}</Badge>
            </Row>
          }
        />
        <ListRow
          lead={<Icon name="calendar" size={14} tone="dim" />}
          title={t('adminKnowledge.origins.dated')}
          meta={
            <Row wrap gap={8}>
              <Text size="small" tone="dim">
                {t('adminKnowledge.origins.dated_note')}
              </Text>
              <Badge>{countOrDash(waitingCounts?.dated)}</Badge>
            </Row>
          }
        />
        <ListRow
          lead={<Icon name="edit" size={14} tone="dim" />}
          title={t('adminKnowledge.origins.admin')}
          last
          meta={
            <Row wrap gap={8}>
              <Text size="small" tone="dim">
                {t('adminKnowledge.origins.admin_note')}
              </Text>
              <Badge>{countOrDash(waitingCounts?.admin)}</Badge>
            </Row>
          }
        />
      </List>
    </Card>
  );
}

export function HoldingsCard({ numbers }: { numbers: KnowledgeList['numbers'] | undefined }) {
  const { t, format } = useWords();
  if (numbers === undefined) return null;
  const counts = allProductTypes.map((type) => ({
    type,
    count: numbers.by_product_type[type] ?? 0,
  }));
  const max = Math.max(1, ...counts.map((c) => c.count));

  return (
    <Card
      title={t('adminKnowledge.holdings.title')}
      note={format.number(numbers.total)}
      level={3}
      anchor="holdings"
    >
      {numbers.total === 0 ? (
        <Text size="small" tone="faint">
          {t('adminKnowledge.holdings.empty')}
        </Text>
      ) : (
        <Stack gap={4}>
          {counts.map(({ type, count }) => (
            <HBar
              key={type}
              label={t(productTypeWords[type])}
              share={count / max}
              value={format.number(count)}
            />
          ))}
        </Stack>
      )}
    </Card>
  );
}
