/** The learning ledger: `/lessons`, `/lessons/:lesson`. Chapter 18a §12.6, §14 rows 14, 21, and 39. */
import { ActAnswer, ActButton, isHidden, LevelPlaceholder, ListReading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Chip,
  Code,
  Cols,
  Empty,
  List,
  ListRow,
  Note,
  PageHead,
  ProductDot,
  productColor,
  Row,
  Segments,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { LessonDetailCard } from './parts/detail.tsx';
import { ProposeLessonModal, RejectLessonModal, RollbackLessonModal } from './parts/modals.tsx';
import {
  type LessonScope,
  type LessonState,
  lessonScopes,
  lessonStates,
  scopeWords,
  stateChip,
  stateWords,
} from './parts/shared.ts';
import { LessonStepsCard, SharedRecordCard } from './parts/shared-record.tsx';

const { useReadPages, useAct, useParams, useGo } = screenHooks('Lessons');

const platformSupportWords = {
  several_organizations: 'lessons.platform.support.several_organizations',
  early_results: 'lessons.platform.support.early_results',
} as const;

function LessonsScreen() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, setTold] = useState<string | null>(null);

  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rollbackId, setRollbackId] = useState<string | null>(null);
  const [proposeOpen, setProposeOpen] = useState(false);

  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const activeScope = params.scope as LessonScope | null;
  const activeState = params.state as LessonState | null;

  const list = useReadPages(
    'lesson.list',
    {
      ...(activeScope === null ? {} : { scope: activeScope }),
      ...(activeState === null ? {} : { state: activeState }),
      limit: 20,
    },
    { events: ['lesson.*', 'decision.*'] },
  );

  const accept = useAct('lesson.accept', {
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => setTold(t('lessons.accept_done')),
  });
  const undo = useAct('decision.undo', {
    refresh: ['lesson.list', 'lesson.get'],
    onDone: () => setTold(t('lessons.undo_done')),
  });

  const counts = list.beside?.counts ?? null;
  const platform = list.beside?.platform ?? null;
  const totalCount =
    counts === null
      ? null
      : counts.proposed +
        counts.applied +
        counts.waiting_review +
        counts.rejected +
        counts.rolled_back +
        counts.expired;

  const isFiltered = activeScope !== null || activeState !== null;
  const title =
    totalCount === null
      ? t('lessons.title.loading')
      : totalCount === 0
        ? t('lessons.title.empty')
        : t('lessons.title.summary', { count: totalCount });

  const selectedId = params.lesson ?? list.items[0]?.id ?? null;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('lessons.eyebrow')}
        title={title}
        sub={t('lessons.sub')}
        actions={
          <Button
            label={t('lessons.propose')}
            icon="plus"
            onPress={() => setProposeOpen(true)}
            anchor="propose-lesson"
          />
        }
      />

      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>
      <ActAnswer act={accept} label={t('lessons.accept')} />
      <ActAnswer act={undo} label={t('lessons.undo')} />

      {counts === null ? null : (
        <Cols min={200} gap={12}>
          <Card level={2} title={t('lessons.kpi.applied')}>
            <Stack gap={4}>
              <Text size="large" weight={600}>
                {format.number(counts.applied)}
              </Text>
              <Text size="small" tone="dim">
                {t('lessons.kpi.applied_sub')}
              </Text>
            </Stack>
          </Card>
          <Card level={2} title={t('lessons.kpi.waiting')}>
            <Stack gap={4}>
              <Text size="large" weight={600}>
                {format.number(counts.proposed + counts.waiting_review)}
              </Text>
              <Text size="small" tone="dim">
                {t('lessons.kpi.waiting_sub', {
                  proposed: format.number(counts.proposed),
                  platform: format.number(counts.waiting_review),
                })}
              </Text>
            </Stack>
          </Card>
          <Card level={2} title={t('lessons.kpi.rolled_back')}>
            <Stack gap={4}>
              <Text size="large" weight={600}>
                {format.number(counts.rolled_back)}
              </Text>
              <Text size="small" tone="dim">
                {t('lessons.kpi.rolled_back_sub')}
              </Text>
            </Stack>
          </Card>
          <Card level={2} title={t('lessons.kpi.rejected_expired')}>
            <Stack gap={4}>
              <Text size="large" weight={600}>
                {format.number(counts.rejected + counts.expired)}
              </Text>
              <Text size="small" tone="dim">
                {t('lessons.kpi.rejected_expired_sub', {
                  rejected: format.number(counts.rejected),
                  expired: format.number(counts.expired),
                })}
              </Text>
            </Stack>
          </Card>
        </Cols>
      )}

      <Row wrap gap={12}>
        <Segments
          label={t('lessons.filter.scope')}
          value={activeScope ?? 'all'}
          onChange={(next) => setParams({ scope: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('lessons.filter.scope_all') },
            ...lessonScopes.map((s) => ({ value: s, label: t(scopeWords[s]) })),
          ]}
          anchor="filter-scope"
        />
        <Segments
          label={t('lessons.filter.state')}
          value={activeState ?? 'all'}
          onChange={(next) => setParams({ state: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('lessons.filter.state_all') },
            ...lessonStates.map((s) => ({ value: s, label: t(stateWords[s]) })),
          ]}
          anchor="filter-state"
        />
      </Row>

      {params.lesson === null ? null : (
        <LessonDetailCard
          lessonId={params.lesson}
          products={products}
          onClose={() => setParams({ lesson: null })}
          onReject={() => setRejectId(params.lesson)}
          onRollback={() => setRollbackId(params.lesson)}
          onDone={setTold}
        />
      )}

      <Card
        level={2}
        title={t('lessons.table.title')}
        note={
          totalCount === null
            ? undefined
            : t('lessons.showing_of', {
                shown: format.number(list.items.length),
                total: format.number(totalCount),
              })
        }
        body="flush"
        footer={
          <Row wrap gap={12}>
            <Text size="small" tone="dim" grow>
              {t('lessons.table.footer')}
            </Text>
            <Button
              label={t('lessons.table.see_layers')}
              size="small"
              kind="ghost"
              href={go.to('Instructions', {})}
            />
          </Row>
        }
      >
        <ListReading
          read={list}
          empty={
            <Empty
              icon="history"
              anchor="empty"
              action={<Button label={t('lessons.propose')} onPress={() => setProposeOpen(true)} />}
            >
              {isFiltered
                ? t('lessons.table.empty')
                : `${t('lessons.table.empty_none')} ${t('lessons.table.empty_next')}`}
            </Empty>
          }
        >
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('lessons.table.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `lesson-${row.id}`}
                selected={selectedId ?? undefined}
                onOpen={(row) => setParams({ lesson: row.id })}
                columns={[
                  {
                    key: 'date',
                    head: t('lessons.table.col_date'),
                    share: 0.6,
                    cell: (row) => (
                      <Text size="small" face="mono">
                        {format.date(row.proposed.at)}
                      </Text>
                    ),
                    text: (row) => format.date(row.proposed.at),
                  },
                  {
                    key: 'lesson',
                    head: t('lessons.table.col_lesson'),
                    share: 2.2,
                    cell: (row) => (
                      <Stack gap={4}>
                        <Text size="small" weight={600}>
                          {row.statement}
                        </Text>
                        {row.evidence.length > 0 ? (
                          <Text size="tiny" tone="dim">
                            {row.evidence[0]?.text ?? ''}
                          </Text>
                        ) : null}
                      </Stack>
                    ),
                    text: (row) => row.statement,
                  },
                  {
                    key: 'scope',
                    head: t('lessons.table.col_scope'),
                    share: 0.9,
                    cell: (row) => {
                      const product =
                        row.product === null ? undefined : products.find((p) => p.id === row.product?.id);
                      return (
                        <Stack gap={2}>
                          <Row gap={6}>
                            {product === undefined ? null : (
                              <ProductDot color={productColor(product.place)} />
                            )}
                            <Text size="small" weight={600}>
                              {t(scopeWords[row.scope])}
                            </Text>
                          </Row>
                          <Text size="tiny" tone="faint">
                            {row.product?.name ?? t('lessons.table.all_products')}
                          </Text>
                        </Stack>
                      );
                    },
                    text: (row) => `${t(scopeWords[row.scope])} ${row.product?.name ?? ''}`,
                  },
                  {
                    key: 'state',
                    head: t('lessons.table.col_state'),
                    share: 1.2,
                    cell: (row) => {
                      const isDefaulted = row.defaulted_at !== null && row.state === 'applied';
                      const waitsForPerson = row.rests_on_outside_text || row.default_action === 'wait';
                      return (
                        <Stack gap={4}>
                          <Row>
                            <Chip state={isDefaulted ? 'sea' : stateChip[row.state]}>
                              {isDefaulted
                                ? t('lessons.state.decided_without_you')
                                : t(stateWords[row.state])}
                            </Chip>
                          </Row>
                          {isDefaulted && row.defaulted_at !== null ? (
                            <Text size="tiny" tone="dim">
                              {t('lessons.table.decided_without_you', {
                                at: format.dateTime(row.defaulted_at),
                              })}
                            </Text>
                          ) : row.state === 'proposed' ? (
                            <Text size="tiny" tone="faint">
                              {waitsForPerson
                                ? t('lessons.table.outside_never_default')
                                : row.answer_by === null
                                  ? t('lessons.table.waits_for_you')
                                  : t('lessons.table.default_apply', {
                                      at: format.dateTime(row.answer_by),
                                    })}
                            </Text>
                          ) : null}
                          {row.prediction.is_up_for_rollback ? (
                            <Text size="tiny" tone="foul">
                              {t('lessons.table.up_for_rollback')}
                            </Text>
                          ) : null}
                          {isDefaulted ? (
                            <ActButton
                              act={undo}
                              input={{ record_kind: 'org_lesson', record_id: row.id }}
                              label={t('lessons.undo')}
                              size="small"
                              kind="ghost"
                              elsewhere
                            />
                          ) : row.state === 'applied' ? (
                            <Button
                              label={t('lessons.rollback')}
                              size="small"
                              kind="ghost"
                              onPress={() => setRollbackId(row.id)}
                            />
                          ) : row.state === 'proposed' ? (
                            <Row wrap gap={4}>
                              <Button
                                label={t('lessons.table.review')}
                                size="small"
                                kind="ghost"
                                onPress={() => setParams({ lesson: row.id })}
                              />
                              <ActButton
                                act={accept}
                                input={{ id: row.id }}
                                label={t('lessons.accept')}
                                size="small"
                                kind="ink"
                                elsewhere
                              />
                              <Button
                                label={t('lessons.reject')}
                                size="small"
                                kind="ghost"
                                onPress={() => setRejectId(row.id)}
                              />
                            </Row>
                          ) : row.state === 'waiting_review' ? (
                            <Button
                              label={t('lessons.table.review')}
                              size="small"
                              kind="ghost"
                              onPress={() => setParams({ lesson: row.id })}
                            />
                          ) : null}
                        </Stack>
                      );
                    },
                    text: (row) => t(stateWords[row.state]),
                  },
                  {
                    key: 'change',
                    head: t('lessons.table.col_change'),
                    share: 2,
                    cell: (row) => {
                      const hasBefore = row.change?.before != null && row.change.before !== '';
                      const hasText = row.change?.text != null && row.change.text !== '';
                      if (row.change === null || (!hasBefore && !hasText)) {
                        return (
                          <Text size="tiny" tone="faint">
                            {row.state === 'rolled_back'
                              ? t('lessons.table.rolled_back_no_diff')
                              : t('lessons.table.no_diff')}
                          </Text>
                        );
                      }
                      const isRolledBack = row.state === 'rolled_back' && !hasBefore && hasText;
                      return (
                        <Code label={t('lessons.detail.diff')}>
                          {isRolledBack
                            ? [{ kind: 'warning' as const, text: `− ${row.change.text ?? ''}` }]
                            : [
                                ...(hasBefore
                                  ? [
                                      {
                                        kind: 'warning' as const,
                                        text: `− ${row.change.before ?? ''}${hasText ? '\n' : ''}`,
                                      },
                                    ]
                                  : []),
                                ...(hasText
                                  ? [{ kind: 'string' as const, text: `+ ${row.change.text ?? ''}` }]
                                  : []),
                              ]}
                        </Code>
                      );
                    },
                    text: (row) =>
                      row.change?.text ??
                      row.change?.before ??
                      (row.state === 'rolled_back'
                        ? t('lessons.table.rolled_back_no_diff')
                        : t('lessons.table.no_diff')),
                  },
                ]}
              />
              {list.hasMore ? (
                <Row>
                  <Button
                    label={t('lessons.show_more')}
                    busy={list.isReadingMore}
                    onPress={list.more}
                    anchor="show-more"
                  />
                </Row>
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      {platform === null ? null : (
        <Card level={2} title={t('lessons.platform.title')} anchor="platform-learning">
          {isHidden(platform) ? (
            <LevelPlaceholder hidden={platform} />
          ) : platform.items.length === 0 ? (
            <Text size="small" tone="dim">
              {t('lessons.platform.empty')}
            </Text>
          ) : (
            <List label={t('lessons.platform.title')}>
              {platform.items.map((item) => (
                <ListRow
                  key={item.knowledge_item_id}
                  title={item.title}
                  trail={<Tag>{t(platformSupportWords[item.support])}</Tag>}
                />
              ))}
            </List>
          )}
        </Card>
      )}

      <LessonStepsCard />
      <SharedRecordCard lessonId={selectedId} />

      <RejectLessonModal lessonId={rejectId} onClose={() => setRejectId(null)} onDone={setTold} />
      <RollbackLessonModal lessonId={rollbackId} onClose={() => setRollbackId(null)} onDone={setTold} />
      <ProposeLessonModal
        open={proposeOpen}
        products={products}
        onClose={() => setProposeOpen(false)}
        onDone={setTold}
      />
    </Stack>
  );
}

export default defineScreen('Lessons', {
  Component: LessonsScreen,
  title: (t) => t('screen.Lessons'),
});
