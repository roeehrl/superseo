/** Knowledge browser: `/knowledge`, `/knowledge/:item`. Chapter 18a §12.5, §14 row 21 (Power mode). */
import { isHidden, LevelPlaceholder, ListReading, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Card,
  Chip,
  Cols,
  Empty,
  Input,
  List,
  ListRow,
  MainAside,
  Note,
  PageHead,
  Row,
  Segments,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useMemo, useState } from 'react';
import { KnowledgeDetailCard } from './parts/detail.tsx';
import {
  changeHowChip,
  changeHowWords,
  evidenceWords,
  type KnowledgeProductType,
  type KnowledgeSurface,
  productTypes,
  productTypeWords,
  surfaces,
  surfaceWords,
} from './parts/shared.ts';

const { useRead, useReadPages, useParams, useGo } = screenHooks('Knowledge');

/** 30 days before the sample clock date, or fallback relative to now in list items. */
const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

function KnowledgeScreen() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const [told, setTold] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(params.q ?? '');

  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const activeSurface = params.surface as KnowledgeSurface | null;
  const activeType = params.type as KnowledgeProductType | null;
  const isMine = params.mine === true;
  const queryText = (params.q ?? '').trim();
  const isSearching = queryText !== '';

  const list = useReadPages(
    'knowledge.list',
    {
      ...(activeSurface === null ? {} : { surface: activeSurface }),
      ...(activeType === null ? {} : { product_type: activeType }),
      mine: isMine,
      limit: 20,
    },
    { events: ['knowledge.*'] },
  );

  const search = useRead(
    'knowledge.search',
    isSearching
      ? {
          words: queryText,
          ...(activeSurface === null ? {} : { surface: activeSurface }),
          ...(activeType === null ? {} : { product_type: activeType }),
          limit: 25,
        }
      : null,
    { events: ['knowledge.*'] },
  );

  const changedSince = useMemo(() => {
    const firstAt = list.items.find((one) => !isHidden(one.change) && one.change.at !== undefined) ?? null;
    if (firstAt !== null && !isHidden(firstAt.change)) {
      return new Date(Date.parse(firstAt.change.at) - thirtyDaysMs).toISOString();
    }
    return '2026-12-13T00:00:00.000Z';
  }, [list.items]);

  const changed = useRead(
    'knowledge.list',
    { changed_since: changedSince, limit: 10 },
    { events: ['knowledge.*'] },
  );

  const ownSay = useRead('knowledge.list', { mine: true, limit: 20 }, { events: ['knowledge.*'] });

  const numbers = list.beside?.numbers ?? null;
  const title =
    numbers === null ? t('knowledge.title.loading') : t('knowledge.title.summary', { count: numbers.total });

  const selectedId = params.item ?? list.items[0]?.id ?? null;

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('knowledge.eyebrow')}
        title={title}
        sub={t('knowledge.sub')}
        actions={
          <Segments
            label={t('knowledge.tabs.label')}
            value="tactics"
            onChange={(next) => {
              if (next === 'ledger') go.to('Lessons', {});
            }}
            options={[
              { value: 'tactics', label: t('knowledge.tabs.tactics') },
              { value: 'ledger', label: t('knowledge.tabs.ledger') },
            ]}
            anchor="knowledge-tabs"
          />
        }
      />

      <Announce>
        {told === null ? null : <Note state="fair" icon="check" title={told} anchor="told" />}
      </Announce>

      {numbers === null ? null : (
        <Cols min={200} gap={12}>
          <Card level={2} title={t('knowledge.kpi.fit')}>
            <Stack gap={4}>
              <Text size="large" weight={600}>
                {`${format.number(numbers.for_your_products)} ${t('knowledge.kpi.fit_note', {
                  total: format.number(numbers.total),
                })}`}
              </Text>
              <Text size="small" tone="dim">
                {t('knowledge.kpi.fit_sub')}
              </Text>
            </Stack>
          </Card>

          <Card level={2} title={t('knowledge.kpi.evidence')}>
            {isHidden(numbers.by_evidence) ? (
              <LevelPlaceholder hidden={numbers.by_evidence} height={48} />
            ) : (
              <Stack gap={4}>
                <Text size="small">
                  {t('knowledge.kpi.evidence_sub', {
                    strong: format.number(
                      (numbers.by_evidence.documented ?? 0) + (numbers.by_evidence.measured ?? 0),
                    ),
                    moderate: format.number(
                      (numbers.by_evidence.vendor_published ?? 0) + (numbers.by_evidence.practitioner ?? 0),
                    ),
                  })}
                </Text>
              </Stack>
            )}
          </Card>

          <Card level={2} title={t('knowledge.kpi.checked')}>
            {isHidden(numbers.verified_in_90_days) ? (
              <LevelPlaceholder hidden={numbers.verified_in_90_days} height={48} />
            ) : isHidden(numbers.stale) ? (
              <LevelPlaceholder hidden={numbers.stale} height={48} />
            ) : (
              <Stack gap={4}>
                <Text size="large" weight={600}>
                  {`${format.number(numbers.verified_in_90_days)} ${t('knowledge.kpi.fit_note', {
                    total: format.number(numbers.total),
                  })}`}
                </Text>
                <Text size="small" tone="dim">
                  {t('knowledge.kpi.checked_sub', { count: numbers.stale })}
                </Text>
              </Stack>
            )}
          </Card>

          <Card level={2} title={t('knowledge.kpi.say')}>
            <Stack gap={4}>
              <Text size="large" weight={600}>
                {t('knowledge.kpi.say_value', {
                  pinned: format.number(numbers.pinned),
                  vetoed: format.number(numbers.vetoed),
                })}
              </Text>
              <Text size="small" tone="dim">
                {t('knowledge.kpi.say_sub')}
              </Text>
            </Stack>
          </Card>
        </Cols>
      )}

      <Row wrap gap={12}>
        <Segments
          label={t('knowledge.filter.surface')}
          value={activeSurface ?? 'all'}
          onChange={(next) => setParams({ surface: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('knowledge.filter.surface_all') },
            ...surfaces.map((s) => ({ value: s, label: t(surfaceWords[s]) })),
          ]}
          anchor="filter-surface"
        />
        <Segments
          label={t('knowledge.filter.type')}
          value={activeType ?? 'all'}
          onChange={(next) => setParams({ type: next === 'all' ? null : next })}
          options={[
            { value: 'all', label: t('knowledge.filter.type_all') },
            ...productTypes.map((pt) => ({ value: pt, label: t(productTypeWords[pt]) })),
          ]}
          anchor="filter-type"
        />
        <Button
          label={t('knowledge.filter.mine')}
          kind={isMine ? 'ink' : 'plain'}
          size="small"
          icon="filter"
          onPress={() => setParams({ mine: isMine ? null : true })}
          anchor="filter-mine"
        />
        <Row gap={8}>
          <Input
            value={searchDraft}
            onChange={setSearchDraft}
            placeholder={t('knowledge.filter.search_placeholder')}
            anchor="field-search"
          />
          <Button
            label={t('knowledge.filter.search')}
            icon="search"
            size="small"
            onPress={() => setParams({ q: searchDraft.trim() === '' ? null : searchDraft.trim() })}
            anchor="search-submit"
          />
          {isSearching ? (
            <Button
              label={t('knowledge.filter.search_clear')}
              kind="ghost"
              size="small"
              onPress={() => {
                setSearchDraft('');
                setParams({ q: null });
              }}
            />
          ) : null}
        </Row>
      </Row>

      <MainAside
        aside={
          selectedId === null ? (
            <Card level={2} title={t('knowledge.table.title')}>
              <Text size="small" tone="dim">
                {t('knowledge.detail.select_hint')}
              </Text>
            </Card>
          ) : (
            <KnowledgeDetailCard itemId={selectedId} products={products} onDone={setTold} />
          )
        }
      >
        <Stack gap={16}>
          {isSearching ? (
            <Card level={2} title={t('knowledge.table.title')} body="flush" anchor="search-results">
              <Reading read={search}>
                {(result) => (
                  <Stack gap={0}>
                    {result.searched_by === null ? null : (
                      <Note state="plain">
                        {result.searched_by === 'meaning'
                          ? t('knowledge.filter.searched_by_meaning')
                          : t('knowledge.filter.searched_by_words')}
                      </Note>
                    )}
                    <Table
                      label={t('knowledge.table.title')}
                      rows={result.items}
                      keyOf={(row) => row.id}
                      anchorOf={(row) => `item-${row.id}`}
                      selected={selectedId ?? undefined}
                      onOpen={(row) => setParams({ item: row.id })}
                      empty={
                        <Empty icon="search">
                          {`${t('knowledge.table.empty_search')} ${t('knowledge.table.empty_next')}`}
                        </Empty>
                      }
                      columns={[
                        {
                          key: 'tactic',
                          head: t('knowledge.table.col_tactic'),
                          share: 2.4,
                          cell: (row) => (
                            <Stack gap={4}>
                              {isHidden(row.title) ? (
                                <LevelPlaceholder hidden={row.title} height={24} />
                              ) : (
                                <Text size="small" weight={600}>
                                  {row.title}
                                </Text>
                              )}
                              <Tag>{t(surfaceWords[row.surface])}</Tag>
                            </Stack>
                          ),
                          text: (row) => (isHidden(row.title) ? '' : row.title),
                        },
                        {
                          key: 'plans',
                          head: t('knowledge.table.col_plans'),
                          numeric: true,
                          cell: (row) => format.number(row.used_by.plan_items),
                          text: (row) => format.number(row.used_by.plan_items),
                        },
                      ]}
                    />
                  </Stack>
                )}
              </Reading>
            </Card>
          ) : (
            <Card
              level={2}
              title={t('knowledge.table.title')}
              note={
                numbers === null
                  ? undefined
                  : t('knowledge.table.showing_of', {
                      shown: format.number(list.items.length),
                      total: format.number(numbers.total),
                    })
              }
              body="flush"
              footer={
                <Text size="small" tone="dim">
                  {t('knowledge.table.footer')}
                </Text>
              }
            >
              <ListReading
                read={list}
                empty={
                  <Empty icon="book" anchor="empty">
                    {`${t('knowledge.table.empty')} ${t('knowledge.table.empty_next')}`}
                  </Empty>
                }
              >
                {(items) => (
                  <Stack gap={8}>
                    <Table
                      label={t('knowledge.table.title')}
                      rows={items}
                      keyOf={(row) => row.id}
                      anchorOf={(row) => `item-${row.id}`}
                      selected={selectedId ?? undefined}
                      onOpen={(row) => setParams({ item: row.id })}
                      columns={[
                        {
                          key: 'tactic',
                          head: t('knowledge.table.col_tactic'),
                          share: 2.4,
                          cell: (row) => (
                            <Stack gap={4}>
                              {isHidden(row.title) ? (
                                <LevelPlaceholder hidden={row.title} height={24} />
                              ) : (
                                <Text size="small" weight={600}>
                                  {row.title}
                                </Text>
                              )}
                              <Row wrap gap={6}>
                                <Tag>{t(surfaceWords[row.surface])}</Tag>
                                {row.product_types.slice(0, 2).map((pt) => (
                                  <Text key={pt} size="tiny" tone="faint">
                                    {t(productTypeWords[pt])}
                                  </Text>
                                ))}
                              </Row>
                            </Stack>
                          ),
                          text: (row) => (isHidden(row.title) ? '' : row.title),
                        },
                        {
                          key: 'evidence',
                          head: t('knowledge.table.col_evidence'),
                          cell: (row) =>
                            isHidden(row.evidence_strength) ? (
                              <LevelPlaceholder hidden={row.evidence_strength} height={24} />
                            ) : (
                              <Stack gap={2}>
                                <Text size="small" weight={600}>
                                  {t(evidenceWords[row.evidence_strength])}
                                </Text>
                                {isHidden(row.sources) ? null : (
                                  <Text size="tiny" tone="faint">
                                    {t('knowledge.table.sources_count', { count: row.sources })}
                                  </Text>
                                )}
                              </Stack>
                            ),
                          text: (row) =>
                            isHidden(row.evidence_strength) ? '' : t(evidenceWords[row.evidence_strength]),
                        },
                        {
                          key: 'checked',
                          head: t('knowledge.table.col_checked'),
                          cell: (row) =>
                            isHidden(row.last_verified_at) ? (
                              <LevelPlaceholder hidden={row.last_verified_at} height={24} />
                            ) : (
                              <Stack gap={2}>
                                <Text size="small" face="mono">
                                  {row.last_verified_at === null
                                    ? t('knowledge.table.none')
                                    : format.date(row.last_verified_at)}
                                </Text>
                                {!isHidden(row.stale) && row.stale ? (
                                  <Text size="tiny" tone="watch">
                                    {t('knowledge.table.overdue')}
                                  </Text>
                                ) : null}
                              </Stack>
                            ),
                          text: (row) =>
                            isHidden(row.last_verified_at) || row.last_verified_at === null
                              ? t('knowledge.table.none')
                              : format.date(row.last_verified_at),
                        },
                        {
                          key: 'plans',
                          head: t('knowledge.table.col_plans'),
                          numeric: true,
                          cell: (row) => format.number(row.used_by.plan_items),
                          text: (row) => format.number(row.used_by.plan_items),
                        },
                        {
                          key: 'say',
                          head: t('knowledge.table.col_say'),
                          cell: (row) => {
                            const hasPin = row.say.some((s) => s.kind === 'pin');
                            const hasVeto = row.say.some((s) => s.kind === 'veto');
                            if (hasVeto) {
                              return (
                                <Chip state="foul" plain>
                                  {t('knowledge.table.say_veto')}
                                </Chip>
                              );
                            }
                            if (hasPin) {
                              return (
                                <Chip state="fair" plain>
                                  {t('knowledge.table.say_pin')}
                                </Chip>
                              );
                            }
                            return (
                              <Text size="small" tone="faint">
                                {t('knowledge.table.none')}
                              </Text>
                            );
                          },
                          text: (row) =>
                            row.say.some((s) => s.kind === 'veto')
                              ? t('knowledge.table.say_veto')
                              : row.say.some((s) => s.kind === 'pin')
                                ? t('knowledge.table.say_pin')
                                : t('knowledge.table.none'),
                        },
                      ]}
                    />
                    {list.hasMore ? (
                      <Row>
                        <Button
                          label={t('knowledge.table.show_more')}
                          busy={list.isReadingMore}
                          onPress={list.more}
                        />
                      </Row>
                    ) : null}
                  </Stack>
                )}
              </ListReading>
            </Card>
          )}

          <Card level={2} title={t('knowledge.changed.title')} body="flush" anchor="changed-lately">
            <Reading read={changed}>
              {({ items }) =>
                items.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('knowledge.changed.empty')}
                  </Text>
                ) : (
                  <List label={t('knowledge.changed.title')}>
                    {items.map((row) => (
                      <ListRow
                        key={row.id}
                        lead={
                          isHidden(row.change) ? null : (
                            <Chip state={changeHowChip[row.change.how]}>
                              {t(changeHowWords[row.change.how])}
                            </Chip>
                          )
                        }
                        title={isHidden(row.title) ? t('knowledge.changed.title') : row.title}
                        meta={isHidden(row.change) ? undefined : format.date(row.change.at)}
                        onPress={() => setParams({ item: row.id })}
                      >
                        {isHidden(row.title) ? <LevelPlaceholder hidden={row.title} height={24} /> : null}
                      </ListRow>
                    ))}
                  </List>
                )
              }
            </Reading>
          </Card>

          <Card
            level={2}
            title={t('knowledge.say.title')}
            body="flush"
            anchor="own-say"
            footer={
              <Text size="small" tone="dim">
                {t('knowledge.say.footer')}
              </Text>
            }
          >
            <Reading read={ownSay}>
              {({ items }) =>
                items.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('knowledge.say.empty')}
                  </Text>
                ) : (
                  <List label={t('knowledge.say.title')}>
                    {items.flatMap((row) =>
                      row.say.map((say) => (
                        <ListRow
                          key={say.id}
                          lead={
                            <Chip state={say.kind === 'pin' ? 'fair' : 'foul'} plain>
                              {say.kind === 'pin'
                                ? t('knowledge.table.say_pin')
                                : t('knowledge.table.say_veto')}
                            </Chip>
                          }
                          title={isHidden(row.title) ? t('knowledge.say.title') : row.title}
                          meta={[
                            say.product === null
                              ? t('knowledge.say.for_org')
                              : t('knowledge.say.for_product', { product: say.product.name }),
                            say.reason,
                          ]
                            .filter((one): one is string => one !== null && one !== '')
                            .join(' · ')}
                          onPress={() => setParams({ item: row.id })}
                        >
                          {isHidden(row.title) ? <LevelPlaceholder hidden={row.title} height={24} /> : null}
                        </ListRow>
                      )),
                    )}
                  </List>
                )
              }
            </Reading>
          </Card>
        </Stack>
      </MainAside>
    </Stack>
  );
}

export default defineScreen('Knowledge', {
  Component: KnowledgeScreen,
  title: (t) => t('screen.Knowledge'),
});
