/** All runs table with URL-backed filters. Chapter 18b section 2.2. */
import { ListReading } from '@superseo/screens/answer';
import type { ReadPages } from '@superseo/screens/data';
import type { DataOf, ParamsOf } from '@superseo/screens/define';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Empty,
  Input,
  Link,
  ProductDot,
  productColor,
  Row,
  SectionHead,
  Segments,
  Select,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import {
  type RunRow,
  type RunState,
  runChipState,
  runStates,
  runStateWords,
  shortId,
  starterWords,
} from './shared.ts';

const { useGo } = screenHooks('Runs');

import { useProducts } from '@superseo/screens/shell';

export function AllRunsCard({
  list,
  runningItems = [],
  params,
  setParams,
  search,
  onSearchChange,
}: {
  list: ReadPages<DataOf<'main', 'run.list'>>;
  runningItems?: readonly RunRow[];
  params: ParamsOf<'Runs'>;
  setParams: (patch: Partial<ParamsOf<'Runs'>>) => void;
  search: string;
  onSearchChange: (next: string) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const productsRead = useProducts();
  const products = productsRead.state === 'ready' ? productsRead.data.items : [];

  const counts = list.beside?.counts ?? null;
  const total = list.beside?.total ?? null;
  const hasFilters =
    params.state !== null ||
    params.product !== null ||
    params.agent !== null ||
    params.by !== null ||
    search.trim() !== '';

  const productPlace = (productId: string | null) =>
    productId === null ? undefined : products.find((p) => p.id === productId)?.place;
  const agentMap = new Map<string, string>();
  for (const run of [...runningItems, ...list.items]) {
    if (run.agent_id !== null && !agentMap.has(run.agent_id)) {
      agentMap.set(run.agent_id, run.agent_name);
    }
  }
  const activeAgentLabel =
    params.agent === null ? null : (agentMap.get(params.agent) ?? shortId(params.agent));
  if (params.agent !== null && !agentMap.has(params.agent)) {
    agentMap.set(params.agent, shortId(params.agent));
  }
  const agentOptions = [...agentMap.entries()].map(([value, label]) => ({ value, label }));

  return (
    <Stack gap={12}>
      <SectionHead index={t('runs.table.index')} title={t('runs.table.title')} />
      <Card
        level={2}
        body="flush"
        footer={
          <Row wrap gap={8}>
            {total !== null ? (
              <Text size="small" tone="dim">
                {t('runs.table.footer.cost', {
                  cost: format.money(total.cost_micros),
                  count: total.runs,
                })}
              </Text>
            ) : null}
            <Text size="small" tone="faint">
              {t('runs.table.footer.note')}
            </Text>
          </Row>
        }
        anchor="runs-table-card"
      >
        <Stack gap={12}>
          <Row wrap gap={12}>
            <Segments<RunState | 'all'>
              label={t('runs.table.filter.state')}
              value={params.state ?? 'all'}
              onChange={(next) => setParams({ state: next === 'all' ? null : next })}
              options={[
                {
                  value: 'all',
                  label:
                    total !== null
                      ? `${t('runs.table.filter.all_states')} ${format.number(total.runs)}`
                      : t('runs.table.filter.all_states'),
                },
                ...runStates.map((state) => ({
                  value: state,
                  label:
                    counts !== null && counts[state] !== undefined
                      ? `${t(runStateWords[state])} ${format.number(counts[state])}`
                      : t(runStateWords[state]),
                })),
              ]}
              anchor="filter-state"
            />
          </Row>
          <Row wrap gap={12} align="end">
            <Select
              label={t('runs.table.filter.product')}
              value={params.product ?? 'all'}
              onChange={(next) => setParams({ product: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('runs.table.filter.all_products') },
                ...products.map((p) => ({ value: p.key, label: p.name })),
              ]}
              closeLabel={t('runs.table.close')}
              anchor="filter-product"
            />
            <Select
              label={t('runs.table.col.agent')}
              value={params.agent ?? 'all'}
              onChange={(next) => setParams({ agent: next === 'all' ? null : next })}
              options={[{ value: 'all', label: t('runs.table.filter.all_states') }, ...agentOptions]}
              closeLabel={t('runs.table.close')}
              anchor="filter-agent"
            />
            <Select
              label={t('runs.table.filter.by')}
              value={params.by ?? 'all'}
              onChange={(next) => setParams({ by: next === 'all' ? null : next })}
              options={[
                { value: 'all', label: t('runs.table.filter.anyone') },
                { value: 'supervisor', label: t(starterWords.supervisor) },
                { value: 'page', label: t(starterWords.page) },
                { value: 'coding_agent', label: t(starterWords.coding_agent) },
              ]}
              closeLabel={t('runs.table.close')}
              anchor="filter-by"
            />
            <Input
              label={t('runs.table.filter.search')}
              placeholder={t('runs.table.filter.search_placeholder')}
              value={search}
              onChange={onSearchChange}
              anchor="filter-search"
            />
            {params.agent !== null && activeAgentLabel !== null ? (
              <Row gap={4}>
                <Tag>{t('runs.table.filter.agent_active', { agent: activeAgentLabel })}</Tag>
                <Button
                  size="small"
                  kind="ghost"
                  icon="x"
                  label={t('runs.table.filter.agent_clear')}
                  anchor="clear-agent-filter"
                  onPress={() => setParams({ agent: null })}
                />
              </Row>
            ) : null}
          </Row>
          <ListReading
            read={list}
            empty={
              <Empty
                action={
                  hasFilters ? (
                    <Button
                      label={t('runs.table.clear_filters')}
                      onPress={() => {
                        setParams({ state: null, product: null, agent: null, by: null });
                        onSearchChange('');
                      }}
                    />
                  ) : undefined
                }
              >
                {hasFilters ? t('runs.table.empty_filtered') : t('runs.table.empty')}
              </Empty>
            }
          >
            {(items) => {
              const sortedItems = [...items].sort((a, b) => {
                const aMs = new Date(a.started_at ?? a.created_at).getTime();
                const bMs = new Date(b.started_at ?? b.created_at).getTime();
                return bMs - aMs;
              });
              return (
                <Table<RunRow>
                  label={t('runs.table.label')}
                  rows={sortedItems}
                  keyOf={(row) => row.id}
                  anchorOf={(row) => `run-${row.id}`}
                  minWidth={1080}
                  columns={[
                    {
                      key: 'run',
                      head: t('runs.table.col.run'),
                      share: 0.65,
                      text: (row) => shortId(row.id),
                      cell: (row) => (
                        <Link href={go.to('RunDetail', { run: row.id })}>{shortId(row.id)}</Link>
                      ),
                    },
                    {
                      key: 'agent',
                      head: t('runs.table.col.agent'),
                      share: 1.25,
                      text: (row) => row.agent_name,
                      cell: (row) => (
                        <Stack gap={4}>
                          <Text size="small" weight={600}>
                            {row.agent_name}
                          </Text>
                          <Text size="small" tone="faint">
                            {t(starterWords[row.started.from])}
                          </Text>
                        </Stack>
                      ),
                    },
                    {
                      key: 'product',
                      head: t('runs.table.col.product'),
                      share: 0.85,
                      text: (row) => row.product?.name ?? t('runs.table.org'),
                      cell: (row) => {
                        const place = productPlace(row.product?.id ?? null);
                        return (
                          <Row gap={4}>
                            {place === undefined ? null : <ProductDot color={productColor(place)} />}
                            <Text size="small">{row.product?.name ?? t('runs.table.org')}</Text>
                          </Row>
                        );
                      },
                    },
                    {
                      key: 'what',
                      head: t('runs.table.col.what'),
                      share: 1.9,
                      text: (row) =>
                        row.is_private ? t('runs.table.private') : (row.what ?? row.agent_name),
                      cell: (row) => {
                        const subtitle =
                          row.state === 'queued' && row.queued_for === 'a_free_place'
                            ? t('runs.table.queued_place')
                            : row.state === 'queued'
                              ? t('runs.table.queued_worker')
                              : row.state === 'stopped_budget' && row.state_reason !== null
                                ? t('runs.table.stopped_budget', { reason: row.state_reason })
                                : row.wait !== null
                                  ? row.wait.ends
                                  : row.state_reason;
                        return (
                          <Stack gap={4}>
                            <Text size="small">
                              {row.is_private ? t('runs.table.private') : (row.what ?? row.agent_name)}
                            </Text>
                            {subtitle !== null && subtitle !== undefined ? (
                              <Text size="small" tone="dim">
                                {subtitle}
                              </Text>
                            ) : null}
                          </Stack>
                        );
                      },
                    },
                    {
                      key: 'started',
                      head: t('runs.table.col.started'),
                      share: 0.85,
                      text: (row) => format.time(row.started_at ?? row.created_at),
                      cell: (row) => (
                        <Text size="small" face="mono">
                          {format.time(row.started_at ?? row.created_at)}
                        </Text>
                      ),
                    },
                    {
                      key: 'duration',
                      head: t('runs.table.col.duration'),
                      share: 0.8,
                      numeric: true,
                      cell: (row) => format.duration(row.active_ms, 'short'),
                    },
                    {
                      key: 'steps',
                      head: t('runs.table.col.steps'),
                      share: 0.55,
                      numeric: true,
                      cell: (row) => format.number(row.steps_used),
                    },
                    {
                      key: 'cost',
                      head: t('runs.table.col.cost'),
                      share: 0.7,
                      numeric: true,
                      cell: (row) => format.money(row.cost_with_subagents_micros),
                    },
                    {
                      key: 'state',
                      head: t('runs.table.col.state'),
                      share: 1.55,
                      text: (row) => t(runStateWords[row.state]),
                      cell: (row) => (
                        <Chip state={runChipState[row.state]}>{t(runStateWords[row.state])}</Chip>
                      ),
                    },
                  ]}
                />
              );
            }}
          </ListReading>
        </Stack>
      </Card>
    </Stack>
  );
}
