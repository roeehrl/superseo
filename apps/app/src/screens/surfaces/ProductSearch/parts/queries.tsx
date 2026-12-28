/** Query groups and tracked queries. Chapter 18a section 10.1. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Outside, type OutsideText } from '@superseo/screens/records';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Empty,
  Field,
  Input,
  Row,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking, parseQueryLines } from './shared.tsx';

const { useReadPages, useAct, useForm } = screenHooks('ProductSearch');

type QueryGroup = DataOf<'main', 'metric.query_group_list'>['items'][number];
type SearchQuery = QueryGroup['top_queries'][number];
type SitePage = DataOf<'main', 'source.page_list'>['items'][number];

const intentWords = {
  task: 'productSearch.intent.task',
  how_to: 'productSearch.intent.how_to',
  problem: 'productSearch.intent.problem',
  comparison: 'productSearch.intent.comparison',
  alternative: 'productSearch.intent.alternative',
  best_of: 'productSearch.intent.best_of',
  pricing: 'productSearch.intent.pricing',
  definition: 'productSearch.intent.definition',
  brand: 'productSearch.intent.brand',
} as const;

function EditGroupDialog({
  group,
  pages,
  queryLines,
  ungroupedQueries,
  onClose,
  onDone,
}: {
  group: QueryGroup;
  pages: readonly SitePage[];
  queryLines: Map<number, OutsideText>;
  ungroupedQueries: readonly SearchQuery[];
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const [selectedAddIds, setSelectedAddIds] = useState<string[]>([]);
  const form = useForm('metric.query_group_update', {
    initial: {
      group_id: group.id,
      label: group.label,
      page_id: group.page?.id ?? null,
    },
    source: { label: group.label, page_id: group.page?.id ?? null },
    onDone: () => {
      onDone(t('productSearch.groups.saved'));
      onClose();
    },
  });
  const label = form.field('label');
  const pageId = form.field('page_id');

  const removeAct = useAct('metric.query_group_update', {
    refresh: ['metric.query_group_list'],
    onDone: () => onDone(t('productSearch.groups.saved')),
  });

  const pickable = ungroupedQueries.filter((q): q is SearchQuery & { id: string } => q.id !== null);
  const toggleAddId = (id: string, checked: boolean) => {
    const next = checked ? [...selectedAddIds, id] : selectedAddIds.filter((item) => item !== id);
    setSelectedAddIds(next);
    form.set({ add_query_ids: next.length > 0 ? next : undefined });
  };

  return (
    <Asking
      title={t('productSearch.groups.edit_one', { label: group.label })}
      closeLabel={t('productSearch.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('productSearch.cancel')} onPress={onClose} anchor="cancel-group" />
          <ActButton form={form} label={t('productSearch.groups.save')} kind="ink" anchor="save-group" />
        </>
      }
    >
      <ChangedNote
        changed={form.changed}
        labels={{
          label: t('productSearch.groups.label_field'),
          page_id: t('productSearch.groups.page_field'),
        }}
      />
      <Field label={t('productSearch.groups.label_field')} error={label.error}>
        <Input value={label.value ?? ''} onChange={label.onChange} anchor="group-label" />
      </Field>
      <Field label={t('productSearch.groups.page_field')} error={pageId.error}>
        <Select
          value={pageId.value ?? ''}
          onChange={(next) => pageId.onChange(next === '' ? null : next)}
          options={[
            { value: '', label: t('productSearch.groups.page_none') },
            ...pages.map((p) => ({ value: p.id, label: p.title || p.url })),
          ]}
          closeLabel={t('productSearch.close')}
          anchor="group-page"
        />
      </Field>
      <Stack gap={6}>
        <Text size="small" weight={600}>
          {t('productSearch.groups.add_query_label')}
        </Text>
        <Text size="small" tone="dim">
          {pickable.length > 0
            ? t('productSearch.groups.add_query_hint')
            : t('productSearch.groups.no_ungrouped_pick')}
        </Text>
        {pickable.map((q) => {
          const outsideText = queryLines.get(q.outside_line);
          const display = outsideText?.text ?? t('productSearch.groups.query_line', { line: q.outside_line });
          return (
            <Checkbox
              key={q.id}
              label={display}
              checked={selectedAddIds.includes(q.id)}
              onChange={(checked) => toggleAddId(q.id, checked)}
              anchor={`add-query-${q.id}`}
            />
          );
        })}
      </Stack>
      {group.top_queries.some((q) => q.id !== null) ? (
        <Stack gap={6}>
          <Text size="small" tone="dim">
            {t('productSearch.groups.top_queries')}
          </Text>
          {group.top_queries
            .filter((q): q is SearchQuery & { id: string } => q.id !== null)
            .map((q) => {
              const outsideText = queryLines.get(q.outside_line);
              return (
                <Row key={q.id} justify="spread" gap={8}>
                  {outsideText !== undefined ? (
                    <Outside text={outsideText} short />
                  ) : (
                    <Text size="small">{t('productSearch.groups.query_line', { line: q.outside_line })}</Text>
                  )}
                  <ActButton
                    act={removeAct}
                    input={{ group_id: group.id, remove_query_ids: [q.id] }}
                    label={t('productSearch.groups.remove_query')}
                    size="small"
                    anchor={`remove-query-${q.id}`}
                  />
                </Row>
              );
            })}
        </Stack>
      ) : null}
    </Asking>
  );
}

function TrackQueryDialog({
  productId,
  groupId,
  onClose,
  onDone,
}: {
  productId: string;
  groupId: string | null;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const form = useForm('sample.tracked_query_add', {
    initial: {
      product_id: productId,
      text: '',
      country: 'US',
      language: 'en',
      device: 'desktop',
      ...(groupId === null ? {} : { group_id: groupId }),
    },
    onDone: () => {
      onDone(t('productSearch.tracked.added'));
      onClose();
    },
  });
  const text = form.field('text');
  const country = form.field('country');
  const language = form.field('language');
  const device = form.field('device');

  return (
    <Asking
      title={t('productSearch.tracked.add')}
      closeLabel={t('productSearch.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('productSearch.cancel')} onPress={onClose} anchor="cancel-track" />
          <ActButton
            form={form}
            label={t('productSearch.tracked.add_submit')}
            kind="ink"
            anchor="submit-track"
          />
        </>
      }
    >
      <Field label={t('productSearch.tracked.query')} error={text.error}>
        <Input value={text.value ?? ''} onChange={text.onChange} anchor="track-query-text" />
      </Field>
      <Row gap={12}>
        <Field label={t('productSearch.tracked.country')} error={country.error}>
          <Input value={country.value ?? ''} onChange={country.onChange} anchor="track-country" />
        </Field>
        <Field label={t('productSearch.tracked.language')} error={language.error}>
          <Input value={language.value ?? ''} onChange={language.onChange} anchor="track-language" />
        </Field>
      </Row>
      <Field label={t('productSearch.tracked.device')} error={device.error}>
        <Select
          value={device.value ?? 'desktop'}
          onChange={(next) => device.onChange(next === 'phone' ? 'phone' : 'desktop')}
          options={[
            { value: 'desktop', label: t('productSearch.tracked.device_desktop') },
            { value: 'phone', label: t('productSearch.tracked.device_phone') },
          ]}
          closeLabel={t('productSearch.close')}
          anchor="track-device"
        />
      </Field>
    </Asking>
  );
}

export function QueriesSection({
  productId,
  window,
  engine,
  groupId,
  onSelectGroup,
  pages,
  isArchived,
  onDone,
}: {
  productId: string;
  window: '28d' | 'prev' | '6w' | '3m' | '16m' | string;
  engine: 'google' | 'bing' | undefined;
  groupId: string | null;
  onSelectGroup: (next: string | null) => void;
  pages: readonly SitePage[];
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('productSearch.archived.about') : undefined;
  const [editing, setEditing] = useState<QueryGroup | null>(null);
  const [addingTracked, setAddingTracked] = useState(false);

  const groups = useReadPages(
    'metric.query_group_list',
    {
      product_id: productId,
      window: window as '28d',
      ...(engine === undefined ? {} : { engine }),
      ...(groupId === null ? {} : { group_id: groupId }),
      top: 5,
      limit: 50,
    },
    { events: ['round.*', 'placement.*'] },
  );

  const tracked = useReadPages(
    'sample.tracked_query_list',
    {
      product_id: productId,
      ...(groupId === null ? {} : { group_id: groupId }),
      state: 'active',
      limit: 50,
    },
    { events: ['round.*'] },
  );

  const removeTracked = useAct('sample.tracked_query_remove', {
    refresh: ['sample.tracked_query_list'],
    onDone: () => onDone(t('productSearch.tracked.removed')),
  });

  const ungrouped = groups.beside?.ungrouped ?? null;
  const queryLines = parseQueryLines(groups.outside);

  return (
    <Stack gap={16}>
      <Card
        level={2}
        title={t('productSearch.groups.title')}
        note={t('productSearch.groups.note')}
        actions={
          groupId === null ? undefined : (
            <Button
              label={t('productSearch.groups.clear_filter')}
              size="small"
              onPress={() => onSelectGroup(null)}
              anchor="clear-group-filter"
            />
          )
        }
      >
        <ListReading
          read={groups}
          empty={
            <Empty icon="search">
              {groupId === null ? t('productSearch.groups.empty') : t('productSearch.groups.filtered_empty')}
            </Empty>
          }
        >
          {(items) => (
            <Stack gap={12}>
              <Table
                label={t('productSearch.groups.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `group-${row.id}`}
                minWidth={900}
                columns={[
                  {
                    key: 'label',
                    head: t('productSearch.groups.title'),
                    share: 3.4,
                    cell: (row) => (
                      <Stack gap={6}>
                        <Row wrap gap={8} align="center">
                          <Button
                            label={row.label}
                            kind="ghost"
                            size="small"
                            onPress={() => onSelectGroup(row.id === groupId ? null : row.id)}
                            anchor={`group-select-${row.id}`}
                          />
                        </Row>
                        <Stack gap={4}>
                          {row.top_queries.map((q) => {
                            const text = queryLines.get(q.outside_line);
                            if (text === undefined) return null;
                            const metrics = [
                              ...(q.numbers === null
                                ? []
                                : [
                                    t('productSearch.groups.query_clicks', {
                                      clicks: format.number(q.numbers.clicks),
                                    }),
                                    t('productSearch.groups.query_impressions', {
                                      impressions: format.number(q.numbers.impressions),
                                    }),
                                  ]),
                              ...(q.results_page?.position != null
                                ? [
                                    t('productSearch.groups.query_position', {
                                      position: format.number(q.results_page.position),
                                    }),
                                  ]
                                : []),
                            ];
                            return (
                              <Row key={`${row.id}-${q.outside_line}`} wrap gap={8} align="center">
                                <Outside text={text} short />
                                {metrics.length === 0 ? null : (
                                  <Text size="tiny" face="mono" tone="faint">
                                    {metrics.join(' · ')}
                                  </Text>
                                )}
                                {q.results_page?.ai_overview_shown ? (
                                  <Chip state={q.results_page.ai_overview_cites_us ? 'fair' : 'plain'}>
                                    {q.results_page.ai_overview_cites_us
                                      ? t('productSearch.groups.ai_cites')
                                      : t('productSearch.groups.ai_overview')}
                                  </Chip>
                                ) : null}
                              </Row>
                            );
                          })}
                        </Stack>
                      </Stack>
                    ),
                  },
                  {
                    key: 'intent',
                    head: t('productSearch.groups.intent'),
                    share: 0.9,
                    cell: (row) => <Chip state="plain">{t(intentWords[row.intent])}</Chip>,
                  },
                  {
                    key: 'page',
                    head: t('productSearch.groups.page'),
                    share: 1.5,
                    cell: (row) =>
                      row.page !== null ? (
                        <Text size="small">{row.page.title ?? row.page.url.replaceAll('/', '/\u200b')}</Text>
                      ) : (
                        <Text size="small" tone="faint">
                          {t('productSearch.groups.no_page')}
                        </Text>
                      ),
                  },
                  {
                    key: 'queries',
                    head: t('productSearch.groups.queries'),
                    share: 0.7,
                    numeric: true,
                    cell: (row) => format.number(row.queries),
                  },
                  {
                    key: 'clicks',
                    head: t('productSearch.groups.clicks'),
                    share: 0.7,
                    numeric: true,
                    cell: (row) => (row.numbers === null ? '—' : format.number(row.numbers.clicks)),
                  },
                  {
                    key: 'share',
                    head: t('productSearch.groups.share'),
                    share: 0.7,
                    numeric: true,
                    cell: (row) => (row.share_of_clicks === null ? '—' : format.percent(row.share_of_clicks)),
                  },
                  {
                    key: 'edit',
                    head: t('productSearch.actions'),
                    share: 0.9,
                    quiet: true,
                    cell: (row) => (
                      <Button
                        label={t('productSearch.groups.edit')}
                        name={t('productSearch.groups.edit_one', { label: row.label })}
                        size="small"
                        disabled={isArchived}
                        reason={archivedReason}
                        onPress={() => setEditing(row)}
                        anchor={`group-edit-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {groups.hasMore ? (
                <Button label={t('productSearch.show_more')} onPress={groups.more} anchor="groups-more" />
              ) : null}
              {ungrouped !== null && ungrouped.queries > 0 ? (
                <Text size="small" tone="dim">
                  {t('productSearch.groups.ungrouped_count', { count: ungrouped.queries })}
                </Text>
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card
        level={2}
        title={t('productSearch.tracked.title')}
        note={t('productSearch.tracked.note')}
        actions={
          <Button
            label={t('productSearch.tracked.add')}
            icon="plus"
            size="small"
            disabled={isArchived}
            reason={archivedReason}
            onPress={() => setAddingTracked(true)}
            anchor="add-tracked-query"
          />
        }
      >
        <ActAnswer act={removeTracked} label={t('productSearch.tracked.remove')} />
        <ListReading read={tracked} empty={<Empty icon="search">{t('productSearch.tracked.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('productSearch.tracked.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `tracked-${row.id}`}
                columns={[
                  { key: 'text', head: t('productSearch.tracked.query'), cell: (row) => row.text },
                  {
                    key: 'setting',
                    head: t('productSearch.tracked.device'),
                    cell: (row) =>
                      `${row.setting.country ?? '—'} · ${row.setting.language ?? '—'} · ${row.setting.device ?? '—'}`,
                  },
                  {
                    key: 'reading',
                    head: t('productSearch.tracked.reading'),
                    cell: (row) => {
                      if (row.reading === null) {
                        return row.failed !== null ? (
                          <Chip state="foul">{t('productSearch.tracked.failed')}</Chip>
                        ) : (
                          <Text size="small" tone="faint">
                            {t('productSearch.tracked.no_reading')}
                          </Text>
                        );
                      }
                      const main =
                        row.reading.in_top10 && row.reading.position !== null
                          ? t('productSearch.tracked.top10_at', { pos: format.number(row.reading.position) })
                          : t('productSearch.tracked.outside_top10');
                      return (
                        <Stack gap={2}>
                          <Text size="small">{main}</Text>
                          {row.unconfirmed === null ? null : (
                            <Text size="small" tone="dim">
                              {t('productSearch.tracked.unconfirmed', {
                                reading:
                                  row.unconfirmed.position !== null
                                    ? t('productSearch.tracked.top10_at', {
                                        pos: format.number(row.unconfirmed.position),
                                      })
                                    : t('productSearch.tracked.outside_top10'),
                              })}
                            </Text>
                          )}
                        </Stack>
                      );
                    },
                  },
                  {
                    key: 'remove',
                    head: t('productSearch.actions'),
                    quiet: true,
                    cell: (row) => (
                      <ActButton
                        act={removeTracked}
                        input={{ tracked_query_id: row.id }}
                        label={t('productSearch.tracked.remove')}
                        name={t('productSearch.tracked.remove_one', { query: row.text })}
                        size="small"
                        disabled={isArchived}
                        reason={archivedReason}
                        elsewhere
                        anchor={`tracked-remove-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {tracked.hasMore ? (
                <Button label={t('productSearch.show_more')} onPress={tracked.more} anchor="tracked-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      {editing === null ? null : (
        <EditGroupDialog
          group={editing}
          pages={pages}
          queryLines={queryLines}
          ungroupedQueries={ungrouped?.top_queries ?? []}
          onClose={() => setEditing(null)}
          onDone={onDone}
        />
      )}
      {addingTracked ? (
        <TrackQueryDialog
          productId={productId}
          groupId={groupId}
          onClose={() => setAddingTracked(false)}
          onDone={onDone}
        />
      ) : null}
    </Stack>
  );
}
