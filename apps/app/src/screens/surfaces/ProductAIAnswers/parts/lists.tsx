/** Named products, prompts with most to gain, typical answer, cited sources, and plan items. Chapter 18a §10.2. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Outside, RouteMark, TierMark } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Empty,
  Field,
  Link,
  MainAside,
  Progress,
  Row,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking } from './shared.tsx';

const { useRead, useReadPages, useAct, useGo } = screenHooks('ProductAIAnswers');

type NamedItem = DataOf<'main', 'sample.named_list'>['items'][number];
type CitedSourceKind = DataOf<'main', 'sample.source_list'>['items'][number]['kind'];

const sourceKindWords = {
  own_page: 'productAIAnswers.sources.kind_own_page',
  review_directory: 'productAIAnswers.sources.kind_review_directory',
  community_thread: 'productAIAnswers.sources.kind_community_thread',
  comparison_article: 'productAIAnswers.sources.kind_comparison_article',
  list_article: 'productAIAnswers.sources.kind_list_article',
  news: 'productAIAnswers.sources.kind_news',
  documentation: 'productAIAnswers.sources.kind_documentation',
  video: 'productAIAnswers.sources.kind_video',
  store_page: 'productAIAnswers.sources.kind_store_page',
  other_product: 'productAIAnswers.sources.kind_other_product',
  other: 'productAIAnswers.sources.kind_other',
} as const satisfies Record<CitedSourceKind, string>;

function MergeNamedDialog({
  target,
  candidates,
  onClose,
  onDone,
}: {
  target: NamedItem;
  candidates: readonly NamedItem[];
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const options = candidates.filter((one) => one.id !== target.id);
  const [into, setInto] = useState(options[0]?.id ?? '');
  const mergeAct = useAct('sample.named_update', {
    refresh: ['sample.named_list'],
    onDone: () => {
      onDone(t('productAIAnswers.named.updated'));
      onClose();
    },
  });

  return (
    <Asking
      title={t('productAIAnswers.named.merge_one', { name: target.name })}
      closeLabel={t('productAIAnswers.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('productAIAnswers.cancel')} onPress={onClose} anchor="cancel-merge" />
          <ActButton
            act={mergeAct}
            input={{ named_product_id: target.id, merge_into: into }}
            label={t('productAIAnswers.named.merge_submit')}
            kind="ink"
            anchor="confirm-merge"
          />
        </>
      }
    >
      <Field label={t('productAIAnswers.named.merge_into')}>
        <Select
          value={into}
          onChange={setInto}
          options={options.map((one) => ({ value: one.id, label: one.name }))}
          closeLabel={t('productAIAnswers.close')}
          anchor="merge-into-select"
        />
      </Field>
    </Asking>
  );
}

export function AnswersLists({
  productId,
  productKey,
  window,
  engine,
  isArchived,
  onDone,
}: {
  productId: string;
  productKey: string;
  window: string;
  engine: string | null;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('productAIAnswers.archived.about') : undefined;
  const go = useGo();
  const [merging, setMerging] = useState<NamedItem | null>(null);

  const named = useReadPages(
    'sample.named_list',
    {
      product_id: productId,
      window: window as '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      limit: 50,
    },
    { events: ['round.*'] },
  );
  const prompts = useReadPages(
    'sample.prompt_list',
    {
      product_id: productId,
      window: window as '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      sort: 'most_to_gain',
      limit: 10,
    },
    { events: ['round.*'] },
  );
  const sources = useReadPages(
    'sample.source_list',
    {
      product_id: productId,
      window: window as '28d',
      ...(engine === null ? {} : { engine: engine as 'chatgpt' }),
      limit: 10,
    },
    { events: ['round.*'] },
  );
  const plan = useRead(
    'plan.get',
    { product_id: productId, surface: 'answers', states: ['proposed'] },
    { events: ['plan_item.*', 'decision.*'] },
  );

  const typicalSampleId =
    prompts.items.flatMap((p) => p.runs).find((r) => r.state !== 'failed' && r.state !== 'not_read')
      ?.sample_id ?? null;

  const typical = useRead('sample.get', typicalSampleId === null ? null : { sample_id: typicalSampleId }, {
    events: ['round.*'],
  });

  const namedUpdate = useAct('sample.named_update', {
    refresh: ['sample.named_list'],
    onDone: () => onDone(t('productAIAnswers.named.updated')),
  });
  const acceptItem = useAct('plan.item_accept', {
    refresh: ['plan.get'],
    onDone: () => onDone(t('productAIAnswers.plan.accepted')),
  });

  const namedCard = (
    <Card level={2} title={t('productAIAnswers.named.title')}>
      <ActAnswer act={namedUpdate} label={t('productAIAnswers.named.confirm')} />
      <ListReading read={named} empty={<Empty icon="people">{t('productAIAnswers.named.empty')}</Empty>}>
        {(items) => (
          <Stack gap={8}>
            <Table
              label={t('productAIAnswers.named.title')}
              rows={items}
              keyOf={(row) => row.id}
              anchorOf={(row) => `named-${row.id}`}
              minWidth={620}
              columns={[
                {
                  key: 'name',
                  head: t('productAIAnswers.named.name'),
                  share: 1.5,
                  cell: (row) => (
                    <Stack gap={2}>
                      <Text weight={600}>{row.name}</Text>
                      <Chip
                        state={
                          row.is_ours
                            ? 'sea'
                            : row.is_competitor
                              ? 'plain'
                              : row.confirmed_at === null
                                ? 'watch'
                                : 'plain'
                        }
                      >
                        {row.is_ours
                          ? t('productAIAnswers.named.ours')
                          : row.is_competitor
                            ? t('productAIAnswers.named.competitor')
                            : row.confirmed_at === null
                              ? t('productAIAnswers.named.unconfirmed')
                              : t('productAIAnswers.named.other')}
                      </Chip>
                    </Stack>
                  ),
                },
                {
                  key: 'share',
                  head: t('productAIAnswers.named.share'),
                  share: 1.6,
                  cell: (row) => {
                    const ratio = row.value !== null ? row.value : row.base > 0 ? row.count / row.base : 0;
                    const label =
                      row.value !== null
                        ? format.percent(row.value)
                        : `${format.number(row.count)} / ${format.number(row.base)}`;
                    return (
                      <Stack gap={4}>
                        <Row justify="spread" gap={8}>
                          <Text size="small" face="mono">
                            {label}
                          </Text>
                          {row.value !== null ? (
                            <Text size="tiny" face="mono" tone="faint">
                              {`${format.number(row.count)}/${format.number(row.base)}`}
                            </Text>
                          ) : null}
                        </Row>
                        <Progress
                          label={row.name}
                          share={Math.max(0, Math.min(1, ratio))}
                          value={label}
                          state={row.is_ours ? 'sea' : 'plain'}
                        />
                      </Stack>
                    );
                  },
                },
                {
                  key: 'first',
                  head: t('productAIAnswers.named.first'),
                  numeric: true,
                  share: 0.75,
                  cell: (row) => (
                    <Text size="small" face="mono">
                      {row.named_first.value !== null
                        ? format.percent(row.named_first.value)
                        : `${format.number(row.named_first.count)}/${format.number(row.named_first.base)}`}
                    </Text>
                  ),
                },
                {
                  key: 'actions',
                  head: t('productAIAnswers.actions'),
                  share: 1.2,
                  quiet: true,
                  cell: (row) =>
                    row.is_ours ? null : (
                      <Row wrap gap={6}>
                        {!row.is_competitor ? (
                          <ActButton
                            act={namedUpdate}
                            input={{ named_product_id: row.id, is_competitor: true }}
                            label={t('productAIAnswers.named.confirm')}
                            name={t('productAIAnswers.named.confirm_one', { name: row.name })}
                            size="small"
                            disabled={isArchived}
                            reason={archivedReason}
                            elsewhere
                            anchor={`named-confirm-${row.id}`}
                          />
                        ) : null}
                        {items.length > 1 ? (
                          <Button
                            label={t('productAIAnswers.named.merge')}
                            name={t('productAIAnswers.named.merge_one', { name: row.name })}
                            size="small"
                            disabled={isArchived}
                            reason={archivedReason}
                            onPress={() => setMerging(row)}
                            anchor={`named-merge-${row.id}`}
                          />
                        ) : null}
                      </Row>
                    ),
                },
              ]}
            />
            {named.hasMore ? (
              <Button label={t('productAIAnswers.show_more')} onPress={named.more} anchor="named-more" />
            ) : null}
          </Stack>
        )}
      </ListReading>
    </Card>
  );

  const promptsCard = (
    <Card
      level={2}
      title={t('productAIAnswers.prompts.title')}
      actions={
        <Button
          label={t('productAIAnswers.open_prompts')}
          size="small"
          kind="ghost"
          href={go.to('AnswerPrompt', { product: productKey })}
        />
      }
    >
      <ListReading read={prompts} empty={<Empty icon="chat">{t('productAIAnswers.prompts.empty')}</Empty>}>
        {(items) => (
          <Stack gap={8}>
            <Table
              label={t('productAIAnswers.prompts.title')}
              rows={items}
              keyOf={(row) => row.id}
              anchorOf={(row) => `prompt-${row.id}`}
              minWidth={580}
              columns={[
                {
                  key: 'text',
                  head: t('productAIAnswers.prompts.prompt'),
                  share: 2.3,
                  cell: (row) => <Text size="small">{row.text}</Text>,
                },
                {
                  key: 'others_only',
                  head: t('productAIAnswers.prompts.others_only'),
                  share: 0.75,
                  numeric: true,
                  cell: (row) => format.number(row.others_only),
                },
                {
                  key: 'share',
                  head: t('productAIAnswers.prompts.share'),
                  share: 1.4,
                  cell: (row) => {
                    const ratio =
                      row.share.value !== null
                        ? row.share.value
                        : row.share.answers > 0
                          ? row.share.named / row.share.answers
                          : 0;
                    const label =
                      row.share.value !== null
                        ? format.percent(row.share.value)
                        : `${format.number(row.share.named)} / ${format.number(row.share.answers)}`;
                    return (
                      <Stack gap={4}>
                        <Text size="small" face="mono">
                          {label}
                        </Text>
                        <Progress
                          label={row.text}
                          share={Math.max(0, Math.min(1, ratio))}
                          value={label}
                          state={row.share.value !== null ? 'sea' : 'plain'}
                        />
                      </Stack>
                    );
                  },
                },
                {
                  key: 'open',
                  head: t('productAIAnswers.actions'),
                  share: 0.65,
                  quiet: true,
                  cell: (row) => (
                    <Link href={go.to('AnswerPrompt', { product: productKey, prompt: row.id })}>
                      {t('productAIAnswers.prompts.open')}
                    </Link>
                  ),
                },
              ]}
            />
            {prompts.hasMore ? (
              <Button label={t('productAIAnswers.show_more')} onPress={prompts.more} anchor="prompts-more" />
            ) : null}
          </Stack>
        )}
      </ListReading>
    </Card>
  );

  const typicalCard = (
    <Card level={2} title={t('productAIAnswers.answer.title')} anchor="answer">
      {typicalSampleId === null ? (
        <Empty icon="chat">{t('productAIAnswers.answer.empty')}</Empty>
      ) : (
        <Reading read={typical}>
          {(data) => {
            const outsideText = typical.outside.find((o) => o.source === `sample:${data.sample.id}`);
            return (
              <Stack gap={8}>
                <Row wrap gap={8}>
                  <Chip state="plain">{data.sample.engine_name}</Chip>
                  {data.sample.asked_at !== null ? (
                    <Text size="small" tone="dim">
                      {format.dateTime(data.sample.asked_at)}
                    </Text>
                  ) : null}
                </Row>
                {data.text === 'missing' ? (
                  <Text size="small" tone="dim">
                    {t('productAIAnswers.answer.missing')}
                  </Text>
                ) : outsideText !== undefined ? (
                  <Outside text={outsideText} />
                ) : (
                  <Text size="small" tone="faint">
                    {t('productAIAnswers.answer.empty')}
                  </Text>
                )}
              </Stack>
            );
          }}
        </Reading>
      )}
    </Card>
  );

  const sourcesCard = (
    <Card
      level={2}
      title={t('productAIAnswers.sources.title')}
      actions={
        <Button
          label={t('productAIAnswers.open_sources')}
          size="small"
          kind="ghost"
          href={go.to('AnswerSources', { product: productKey })}
        />
      }
    >
      <ListReading read={sources} empty={<Empty icon="link">{t('productAIAnswers.sources.empty')}</Empty>}>
        {(items) => (
          <Stack gap={8}>
            <Table
              label={t('productAIAnswers.sources.title')}
              rows={items}
              keyOf={(row) => row.id}
              anchorOf={(row) => `source-${row.id}`}
              columns={[
                {
                  key: 'url',
                  head: t('productAIAnswers.sources.url'),
                  share: 1.5,
                  cell: (row) => (
                    <Text size="small" face="mono">
                      {row.host}
                    </Text>
                  ),
                },
                {
                  key: 'kind',
                  head: t('productAIAnswers.sources.kind'),
                  cell: (row) => t(sourceKindWords[row.kind]),
                },
                {
                  key: 'us',
                  head: t('productAIAnswers.sources.us'),
                  cell: (row) => (
                    <Chip state={row.names_us === 'yes' ? 'fair' : row.names_us === 'no' ? 'foul' : 'plain'}>
                      {row.names_us === 'yes'
                        ? t('productAIAnswers.sources.yes')
                        : row.names_us === 'no'
                          ? t('productAIAnswers.sources.no')
                          : t('productAIAnswers.sources.unknown')}
                    </Chip>
                  ),
                },
                {
                  key: 'share',
                  head: t('productAIAnswers.sources.share'),
                  numeric: true,
                  cell: (row) =>
                    row.value !== null
                      ? format.percent(row.value)
                      : `${format.number(row.count)} / ${format.number(row.base)}`,
                },
              ]}
            />
            {sources.hasMore ? (
              <Button label={t('productAIAnswers.show_more')} onPress={sources.more} anchor="sources-more" />
            ) : null}
          </Stack>
        )}
      </ListReading>
    </Card>
  );

  const planCard = (
    <Card
      level={2}
      title={t('productAIAnswers.plan.title')}
      actions={
        <Button
          label={t('productAIAnswers.open_plan')}
          size="small"
          kind="ghost"
          href={go.to('ProductPlan', { product: productKey })}
        />
      }
    >
      <ActAnswer act={acceptItem} label={t('productAIAnswers.plan.accept')} />
      <Reading read={plan}>
        {(data) =>
          data.items.length === 0 ? (
            <Empty icon="compass">{t('productAIAnswers.plan.empty')}</Empty>
          ) : (
            <Stack gap={12}>
              {data.items.map((item) => (
                <Row key={item.id} justify="spread" wrap gap={12}>
                  <Stack gap={4}>
                    <Text weight={600}>{item.title}</Text>
                    <Text size="small" tone="dim">
                      {item.reason}
                    </Text>
                    <Row wrap gap={6}>
                      {item.route !== null ? <RouteMark route={item.route} /> : null}
                      {item.text_tier !== null ? <TierMark tier={item.text_tier} /> : null}
                    </Row>
                  </Stack>
                  <ActButton
                    act={acceptItem}
                    input={{ item_id: item.id }}
                    label={t('productAIAnswers.plan.accept')}
                    name={t('productAIAnswers.plan.accept_one', { title: item.title })}
                    size="small"
                    disabled={isArchived}
                    reason={archivedReason}
                    elsewhere
                    anchor={`plan-accept-${item.id}`}
                  />
                </Row>
              ))}
            </Stack>
          )
        }
      </Reading>
    </Card>
  );

  return (
    <Stack gap={16}>
      <MainAside
        width="wide"
        aside={
          <Stack gap={16}>
            {typicalCard}
            {sourcesCard}
            {planCard}
          </Stack>
        }
      >
        <Stack gap={16}>
          {namedCard}
          {promptsCard}
        </Stack>
      </MainAside>

      {merging === null ? null : (
        <MergeNamedDialog
          target={merging}
          candidates={named.items}
          onClose={() => setMerging(null)}
          onDone={onDone}
        />
      )}
    </Stack>
  );
}
