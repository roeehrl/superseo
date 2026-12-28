/** Site pages, page drawer, and programmatic page sets. Chapter 18a section 10.1. */
import { ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Drawer,
  Empty,
  Facts,
  Field,
  Input,
  Row,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { Asking } from './shared.tsx';

const { useRead, useReadPages, useForm } = screenHooks('ProductSearch');

type SitePage = DataOf<'main', 'source.page_list'>['items'][number];
type PageSet = DataOf<'main', 'source.page_set_list'>['items'][number];
type PageSetState = PageSet['state'];

const pageSetStates: readonly PageSetState[] = ['proposed', 'pilot', 'expanding', 'frozen', 'retired'];
const pageSetStateWords = {
  proposed: 'productSearch.sets.state_proposed',
  pilot: 'productSearch.sets.state_pilot',
  expanding: 'productSearch.sets.state_expanding',
  frozen: 'productSearch.sets.state_frozen',
  retired: 'productSearch.sets.state_retired',
} as const satisfies Record<PageSetState, string>;

const findingResultWords = {
  pass: 'productSearch.findings.result_pass',
  fail: 'productSearch.findings.result_fail',
  warn: 'productSearch.findings.result_warn',
  not_applicable: 'productSearch.findings.result_not_applicable',
  could_not_check: 'productSearch.findings.result_could_not_check',
} as const;

const kindOptions = [
  'home',
  'product',
  'guide',
  'comparison',
  'tool',
  'docs',
  'glossary',
  'set_member',
  'other',
] as const;

const kindWords = {
  home: 'productSearch.kind.home',
  product: 'productSearch.kind.product',
  guide: 'productSearch.kind.guide',
  comparison: 'productSearch.kind.comparison',
  tool: 'productSearch.kind.tool',
  docs: 'productSearch.kind.docs',
  glossary: 'productSearch.kind.glossary',
  set_member: 'productSearch.kind.set_member',
  other: 'productSearch.kind.other',
} as const;

type LadderRung =
  | { readonly step: 1; readonly key: 'productSearch.pages.rung_indexed' }
  | { readonly step: 2; readonly key: 'productSearch.pages.rung_impressions' }
  | { readonly step: 3; readonly key: 'productSearch.pages.rung_top20' }
  | { readonly step: 4; readonly key: 'productSearch.pages.rung_clicks' };

/** 6-rung search ladder (09 §7): indexed, impressions, top 20, clicks (branded & links are product-level). */
function pageRungOf(row: SitePage): LadderRung | null {
  const nums = row.numbers;
  if (nums !== null && nums.clicks > 0) return { step: 4, key: 'productSearch.pages.rung_clicks' };
  if (nums !== null && nums.position !== null && nums.position <= 20) {
    return { step: 3, key: 'productSearch.pages.rung_top20' };
  }
  if (nums !== null && nums.impressions > 0) {
    return { step: 2, key: 'productSearch.pages.rung_impressions' };
  }
  if (row.index.is_indexed === true) return { step: 1, key: 'productSearch.pages.rung_indexed' };
  return null;
}

function PageDrawer({
  pageId,
  window,
  onClose,
  onDone,
}: {
  pageId: string;
  window: string;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const detail = useRead(
    'source.page_get',
    { page_id: pageId, window: window as '28d' },
    { events: ['placement.*', 'run.*'] },
  );

  return (
    <Drawer
      open
      title={
        detail.state === 'ready'
          ? detail.data.page.title || detail.data.page.url
          : t('productSearch.pages.drawer_title')
      }
      closeLabel={t('productSearch.close')}
      onClose={onClose}
      anchor="page-drawer"
    >
      <Reading read={detail}>{(data) => <PageDrawerBody data={data} onDone={onDone} />}</Reading>
    </Drawer>
  );
}

function PageDrawerBody({
  data,
  onDone,
}: {
  data: DataOf<'main', 'source.page_get'>;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const form = useForm('source.page_update', {
    initial: {
      page_id: data.page.id,
      kind: data.page.kind,
      repo_path: data.page.repo_path,
      left_alone: data.page.left_alone,
    },
    source: {
      kind: data.page.kind,
      repo_path: data.page.repo_path,
      left_alone: data.page.left_alone,
    },
    onDone: () => onDone(t('productSearch.pages.saved')),
  });
  const kind = form.field('kind');
  const repoPath = form.field('repo_path');
  const leftAlone = form.field('left_alone');

  return (
    <Stack gap={16}>
      <Facts
        items={[
          { key: 'url', term: t('productSearch.pages.url'), value: data.page.url },
          {
            key: 'index',
            term: t('productSearch.pages.index'),
            value:
              data.page.index.is_indexed === true
                ? t('productSearch.pages.indexed')
                : (data.page.index.state ?? t('productSearch.pages.index_unknown')),
          },
          {
            key: 'canonical',
            term: t('productSearch.pages.canonical'),
            value: data.page.canonical_url ?? '—',
          },
          {
            key: 'crawled',
            term: t('productSearch.pages.last_crawled'),
            value:
              data.page.index.last_crawled_at !== null
                ? format.dateTime(data.page.index.last_crawled_at)
                : '—',
          },
        ]}
      />
      <Stack gap={12}>
        <Text weight={600}>{t('productSearch.pages.edit_title')}</Text>
        <ChangedNote
          changed={form.changed}
          labels={{
            kind: t('productSearch.pages.kind'),
            repo_path: t('productSearch.pages.repo_path'),
            left_alone: t('productSearch.pages.left_alone'),
          }}
        />
        <Field label={t('productSearch.pages.kind')} error={kind.error}>
          <Select
            value={kind.value ?? data.page.kind}
            onChange={(next) => kind.onChange(next as SitePage['kind'])}
            options={kindOptions.map((one) => ({ value: one, label: t(kindWords[one]) }))}
            closeLabel={t('productSearch.close')}
            anchor="page-kind"
          />
        </Field>
        <Field label={t('productSearch.pages.repo_path')} error={repoPath.error}>
          <Input
            value={repoPath.value ?? ''}
            onChange={(next) => repoPath.onChange(next === '' ? null : next)}
            anchor="page-repo-path"
          />
        </Field>
        <Checkbox
          label={t('productSearch.pages.left_alone_label')}
          checked={leftAlone.value ?? false}
          onChange={leftAlone.onChange}
          anchor="page-left-alone"
        />
        <Row>
          <ActButton form={form} label={t('productSearch.pages.save')} kind="ink" anchor="save-page" />
        </Row>
      </Stack>

      {data.query_group !== null ? (
        <Stack gap={4}>
          <Text weight={600}>{t('productSearch.pages.query_group_title')}</Text>
          <Text size="small">{data.query_group.label}</Text>
          <Text size="small" tone="dim">
            {t('productSearch.pages.query_group_queries', { count: data.query_group.queries })}
          </Text>
        </Stack>
      ) : null}

      {data.findings.length > 0 ? (
        <Stack gap={8}>
          <Text weight={600}>{t('productSearch.pages.findings_title')}</Text>
          {data.findings.map((finding) => (
            <Row key={finding.id} justify="spread" wrap gap={8}>
              <Stack gap={2}>
                <Text size="small" weight={600}>
                  {finding.check}
                </Text>
                <Text size="small" tone="dim">
                  {finding.what}
                </Text>
              </Stack>
              <Chip
                state={
                  finding.result === 'fail'
                    ? 'foul'
                    : finding.result === 'warn'
                      ? 'watch'
                      : finding.result === 'pass'
                        ? 'fair'
                        : 'plain'
                }
              >
                {t(findingResultWords[finding.result])}
              </Chip>
            </Row>
          ))}
        </Stack>
      ) : null}

      {data.windows.length > 0 ? (
        <Stack gap={8}>
          <Text weight={600}>{t('productSearch.pages.windows_title')}</Text>
          <Table
            label={t('productSearch.pages.windows_title')}
            rows={data.windows}
            keyOf={(w) => `${w.from}-${w.to}`}
            columns={[
              {
                key: 'window',
                head: t('productSearch.window'),
                cell: (w) => `${format.day(w.from)} – ${format.day(w.to)}`,
              },
              {
                key: 'clicks',
                head: t('productSearch.pages.clicks'),
                numeric: true,
                cell: (w) => format.number(w.numbers.clicks),
              },
              {
                key: 'impressions',
                head: t('productSearch.chart.impressions'),
                numeric: true,
                cell: (w) => format.number(w.numbers.impressions),
              },
            ]}
          />
        </Stack>
      ) : null}

      {data.history.length > 0 ? (
        <Stack gap={8}>
          <Text weight={600}>{t('productSearch.pages.history_title')}</Text>
          {data.history.map((entry, idx) => (
            <Row key={`${entry.at}-${idx}`} wrap gap={8}>
              <Text size="small" face="mono" tone="dim">
                {format.dateTime(entry.at)}
              </Text>
              <Text size="small">{entry.what}</Text>
            </Row>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

function PageSetDialog({
  productId,
  existing,
  onClose,
  onDone,
}: {
  productId: string;
  existing: PageSet | null;
  onClose: () => void;
  onDone: (says: string) => void;
}) {
  const { t } = useWords();
  const [fieldsText, setFieldsText] = useState(existing?.required_fields.join('\n') ?? '');
  const form = useForm('source.page_set_update', {
    initial:
      existing === null
        ? {
            product_id: productId,
            name: '',
            dataset_source: '',
            required_fields: [],
            completeness_min: 0.8,
            intent: '',
            pilot_size: 25,
            kill_rule: '',
          }
        : {
            page_set_id: existing.id,
            name: existing.name,
            dataset_source: existing.dataset_source,
            required_fields: existing.required_fields,
            completeness_min: existing.completeness_min,
            intent: existing.intent,
            kill_rule: existing.kill_rule,
            state: existing.state,
          },
    onDone: () => {
      onDone(t('productSearch.sets.saved'));
      onClose();
    },
  });
  const name = form.field('name');
  const dataset = form.field('dataset_source');
  const requiredFields = form.field('required_fields');
  const completeness = form.field('completeness_min');
  const pilotSize = form.field('pilot_size');
  const state = form.field('state');
  const intent = form.field('intent');
  const killRule = form.field('kill_rule');
  const review = form.field('review');

  const handleFields = (raw: string) => {
    setFieldsText(raw);
    const parsed = raw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    form.set({
      required_fields: parsed.length > 0 ? parsed : undefined,
    });
  };

  return (
    <Asking
      title={
        existing === null
          ? t('productSearch.sets.new')
          : t('productSearch.sets.edit_one', { name: existing.name })
      }
      closeLabel={t('productSearch.close')}
      onClose={onClose}
      footer={
        <>
          <Button label={t('productSearch.cancel')} onPress={onClose} anchor="cancel-page-set" />
          <ActButton form={form} label={t('productSearch.sets.save')} kind="ink" anchor="save-page-set" />
        </>
      }
    >
      <Field label={t('productSearch.sets.name')} error={name.error}>
        <Input value={name.value ?? ''} onChange={name.onChange} anchor="set-name" />
      </Field>
      <Field label={t('productSearch.sets.dataset_source')} error={dataset.error}>
        <Input value={dataset.value ?? ''} onChange={dataset.onChange} anchor="set-dataset" />
      </Field>
      <Field
        label={t('productSearch.sets.required_fields')}
        error={
          requiredFields.error ??
          (fieldsText.trim() === '' ? t('productSearch.sets.required_fields_error') : undefined)
        }
      >
        <Textarea value={fieldsText} onChange={handleFields} rows={3} anchor="set-fields" />
      </Field>
      <Row gap={12}>
        <Field label={t('productSearch.sets.completeness_min')} error={completeness.error}>
          <Input
            value={completeness.value === undefined ? '' : String(completeness.value)}
            onChange={(raw) => {
              const num = Number(raw);
              completeness.onChange(raw.trim() === '' || Number.isNaN(num) ? undefined : num);
            }}
            anchor="set-completeness"
          />
        </Field>
        {existing === null ? (
          <Field label={t('productSearch.sets.pilot_size')} error={pilotSize.error}>
            <Input
              value={pilotSize.value === undefined ? '' : String(pilotSize.value)}
              onChange={(raw) => {
                const num = Number(raw);
                pilotSize.onChange(raw.trim() === '' || Number.isNaN(num) ? undefined : Math.round(num));
              }}
              anchor="set-pilot-size"
            />
          </Field>
        ) : (
          <Field label={t('productSearch.sets.state')} error={state.error}>
            <Select
              value={state.value ?? existing.state}
              onChange={(next) => state.onChange(next as PageSetState)}
              options={pageSetStates.map((one) => ({ value: one, label: t(pageSetStateWords[one]) }))}
              closeLabel={t('productSearch.close')}
              anchor="set-state"
            />
          </Field>
        )}
      </Row>
      <Field label={t('productSearch.sets.intent')} error={intent.error}>
        <Input value={intent.value ?? ''} onChange={intent.onChange} anchor="set-intent" />
      </Field>
      <Field label={t('productSearch.sets.kill_rule')} error={killRule.error}>
        <Textarea value={killRule.value ?? ''} onChange={killRule.onChange} rows={2} anchor="set-kill-rule" />
      </Field>
      {existing === null ? null : (
        <Field
          label={t('productSearch.sets.review')}
          hint={t('productSearch.sets.review_hint')}
          error={review.error}
        >
          <Textarea value={review.value ?? ''} onChange={review.onChange} rows={3} anchor="set-review" />
        </Field>
      )}
    </Asking>
  );
}

export function PagesSection({
  productId,
  window,
  pages,
  isArchived,
  onDone,
}: {
  productId: string;
  window: string;
  pages: ReturnType<typeof useReadPages<'source.page_list'>>;
  isArchived: boolean;
  onDone: (says: string) => void;
}) {
  const { t, format } = useWords();
  const archivedReason = isArchived ? t('productSearch.archived.about') : undefined;
  const [openPageId, setOpenPageId] = useState<string | null>(null);
  const [editingSet, setEditingSet] = useState<PageSet | null | 'new'>(null);

  const pageSets = useReadPages(
    'source.page_set_list',
    { product_id: productId, limit: 50 },
    { events: ['placement.*'] },
  );

  return (
    <Stack gap={16}>
      <Card level={2} title={t('productSearch.pages.title')}>
        <ListReading read={pages} empty={<Empty icon="list">{t('productSearch.pages.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('productSearch.pages.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `page-${row.id}`}
                minWidth={860}
                columns={[
                  {
                    key: 'url',
                    head: t('productSearch.pages.url'),
                    share: 2.8,
                    cell: (row) => (
                      <Stack gap={2}>
                        <Text weight={600} lines={1}>
                          {row.title || row.url}
                        </Text>
                        <Text size="small" face="mono" tone="dim" lines={2}>
                          {row.url.replaceAll('/', '/\u200b')}
                        </Text>
                      </Stack>
                    ),
                  },
                  {
                    key: 'kind',
                    head: t('productSearch.pages.kind'),
                    share: 1,
                    cell: (row) => (
                      <Row wrap gap={4}>
                        <Chip state="plain">{t(kindWords[row.kind])}</Chip>
                        {row.left_alone ? (
                          <Chip state="plain">{t('productSearch.pages.left_alone')}</Chip>
                        ) : null}
                      </Row>
                    ),
                  },
                  {
                    key: 'index',
                    head: t('productSearch.pages.index'),
                    cell: (row) =>
                      row.index.is_indexed === true ? (
                        <Chip state="fair">{t('productSearch.pages.indexed')}</Chip>
                      ) : row.index.is_indexed === false ? (
                        <Chip state="watch">{row.index.state ?? t('productSearch.pages.not_indexed')}</Chip>
                      ) : (
                        <Chip state="plain">{t('productSearch.pages.index_unknown')}</Chip>
                      ),
                  },
                  {
                    key: 'rung',
                    head: t('productSearch.pages.rung'),
                    cell: (row) => {
                      const rung = pageRungOf(row);
                      return rung === null ? (
                        <Text size="small" tone="faint">
                          {t('productSearch.pages.rung_none')}
                        </Text>
                      ) : (
                        <Chip state={rung.step >= 4 ? 'fair' : rung.step >= 2 ? 'sea' : 'plain'}>
                          {t('productSearch.pages.rung_step', { step: rung.step, label: t(rung.key) })}
                        </Chip>
                      );
                    },
                  },
                  {
                    key: 'findings',
                    head: t('productSearch.pages.findings'),
                    numeric: true,
                    cell: (row) => format.number(row.open_findings),
                  },
                  {
                    key: 'clicks',
                    head: t('productSearch.pages.clicks'),
                    numeric: true,
                    cell: (row) => (row.numbers === null ? '—' : format.number(row.numbers.clicks)),
                  },
                  {
                    key: 'open',
                    head: t('productSearch.actions'),
                    quiet: true,
                    cell: (row) => (
                      <Button
                        label={t('productSearch.pages.open')}
                        name={t('productSearch.pages.open_one', { title: row.title || row.url })}
                        size="small"
                        onPress={() => setOpenPageId(row.id)}
                        anchor={`page-open-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {pages.hasMore ? (
                <Button label={t('productSearch.show_more')} onPress={pages.more} anchor="pages-more" />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      <Card
        level={2}
        title={t('productSearch.sets.title')}
        actions={
          <Button
            label={t('productSearch.sets.new')}
            icon="plus"
            size="small"
            disabled={isArchived}
            reason={archivedReason}
            onPress={() => setEditingSet('new')}
            anchor="new-page-set"
          />
        }
      >
        <ListReading read={pageSets} empty={<Empty icon="list">{t('productSearch.sets.empty')}</Empty>}>
          {(items) => (
            <Stack gap={8}>
              <Table
                label={t('productSearch.sets.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `page-set-${row.id}`}
                columns={[
                  { key: 'name', head: t('productSearch.sets.name'), cell: (row) => row.name },
                  {
                    key: 'state',
                    head: t('productSearch.sets.state'),
                    cell: (row) => <Chip state="plain">{t(pageSetStateWords[row.state])}</Chip>,
                  },
                  {
                    key: 'pages',
                    head: t('productSearch.sets.pages'),
                    numeric: true,
                    cell: (row) =>
                      t('productSearch.sets.pages_summary', {
                        indexed: format.number(row.pages.indexed),
                        total: format.number(row.pages.total),
                      }),
                  },
                  {
                    key: 'edit',
                    head: t('productSearch.actions'),
                    quiet: true,
                    cell: (row) => (
                      <Button
                        label={t('productSearch.sets.edit')}
                        name={t('productSearch.sets.edit_one', { name: row.name })}
                        size="small"
                        disabled={isArchived}
                        reason={archivedReason}
                        onPress={() => setEditingSet(row)}
                        anchor={`set-edit-${row.id}`}
                      />
                    ),
                  },
                ]}
              />
              {pageSets.hasMore ? (
                <Button
                  label={t('productSearch.show_more')}
                  onPress={pageSets.more}
                  anchor="page-sets-more"
                />
              ) : null}
            </Stack>
          )}
        </ListReading>
      </Card>

      {openPageId === null ? null : (
        <PageDrawer pageId={openPageId} window={window} onClose={() => setOpenPageId(null)} onDone={onDone} />
      )}
      {editingSet === null ? null : (
        <PageSetDialog
          productId={productId}
          existing={editingSet === 'new' ? null : editingSet}
          onClose={() => setEditingSet(null)}
          onDone={onDone}
        />
      )}
    </Stack>
  );
}
