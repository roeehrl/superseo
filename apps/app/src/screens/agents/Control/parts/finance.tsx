/** Directives, Budgets, Cost ledger, Queues/Quotas, and Showing level cards for Control. 18b §2.5. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  type Column,
  Empty,
  Field,
  Input,
  List,
  ListRow,
  Row,
  Segments,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import {
  type AgentDetail,
  type BudgetData,
  budgetPeriodWords,
  budgetSubjectWords,
  type LedgerData,
  type LedgerGroup,
  ledgerGroupValues,
  ledgerGroupWords,
  type PrefsData,
  type ProductRow,
  parseUsdToMicros,
  type QuotaData,
  showingOptions,
  showingWords,
} from './shared.ts';

const { useAct, useGo } = screenHooks('Control');

type ReadLike<T> = Parameters<typeof Reading<T>>[0]['read'];

export function DirectivesCard({
  products,
  selectedProductId,
  onSelectProduct,
  agentRead,
}: {
  products: readonly ProductRow[];
  selectedProductId: string | null;
  onSelectProduct: (id: string) => void;
  agentRead: ReadLike<AgentDetail>;
}) {
  const { t } = useWords();
  const [kind, setKind] = useState<'budget_share' | 'focus' | 'hold' | 'ask'>('focus');
  const [text, setText] = useState('');
  const [share, setShare] = useState('40');
  const setDirective = useAct('agent.directive_set', { refresh: ['agent.get'] });

  const prodId = selectedProductId ?? products[0]?.id ?? null;

  return (
    <Card level={2} title={t('control.directives.title')} note={t('control.directives.sub')}>
      <Stack gap={12}>
        {products.length > 0 ? (
          <Select
            label={t('control.directives.product')}
            value={prodId}
            onChange={onSelectProduct}
            closeLabel={t('control.directives.close')}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
            anchor="directive-product"
          />
        ) : null}

        <Reading read={agentRead}>
          {(agent) => {
            const directives = agent.live?.directives ?? [];
            return directives.length === 0 ? (
              <Empty>{t('control.directives.empty')}</Empty>
            ) : (
              <List label={t('control.directives.title')}>
                {directives.map((d) => (
                  <ListRow
                    key={d.id}
                    title={d.kind}
                    meta={
                      <Text size="small" tone="dim">
                        {String(d.payload.text ?? d.payload.share ?? '')}
                      </Text>
                    }
                  />
                ))}
              </List>
            );
          }}
        </Reading>

        <Row wrap gap={12}>
          <Select
            label={t('control.directives.kind')}
            value={kind}
            onChange={(next) => setKind(next as typeof kind)}
            closeLabel={t('control.directives.close')}
            anchor="directive-kind"
            options={[
              { value: 'budget_share', label: t('control.directives.kind.budget_share') },
              { value: 'focus', label: t('control.directives.kind.focus') },
              { value: 'hold', label: t('control.directives.kind.hold') },
              { value: 'ask', label: t('control.directives.kind.ask') },
            ]}
          />
          {kind === 'budget_share' ? (
            <Field label={t('control.directives.share')}>
              <Input type="number" value={share} onChange={setShare} anchor="directive-share" />
            </Field>
          ) : null}
        </Row>
        <Field label={t('control.directives.text')}>
          <Textarea value={text} onChange={setText} anchor="directive-text" />
        </Field>
        <ActButton
          act={setDirective}
          input={{
            product_id: prodId ?? '',
            kind,
            ...(kind === 'budget_share'
              ? { share: Math.min(100, Math.max(1, Number.parseInt(share, 10) || 10)) }
              : {}),
            ...(text.trim() === '' ? {} : { text: text.trim() }),
          }}
          label={t('control.directives.submit')}
          disabled={prodId === null || (kind !== 'budget_share' && text.trim().length === 0)}
          anchor="directive-submit"
          done={t('control.directives.done')}
        />
      </Stack>
    </Card>
  );
}

export function BudgetsCard({ read }: { read: ReadLike<BudgetData> }) {
  const { t, format } = useWords();
  const setBudget = useAct('budget.set', { refresh: ['budget.get', 'run.list'] });
  const [subject, setSubject] = useState<'organization' | 'product' | 'campaign' | 'agent' | 'connection'>(
    'organization',
  );
  const [period, setPeriod] = useState<'day' | 'month'>('day');
  const [amount, setAmount] = useState('25');

  const parsed = parseUsdToMicros(amount);

  return (
    <Card level={2} title={t('control.budgets.title')} note={t('control.budgets.sub')}>
      <Stack gap={16}>
        <Reading read={read}>
          {(data) =>
            data.budgets.length === 0 ? (
              <Empty>{t('control.budgets.empty')}</Empty>
            ) : (
              <List label={t('control.budgets.title')}>
                {data.budgets.map((b) => (
                  <ListRow
                    key={b.id}
                    title={`${b.name} (${t(budgetPeriodWords[b.period])})`}
                    anchor={`budget-${b.subject}`}
                    meta={
                      <Text size="small" tone="dim">
                        {t('control.budgets.usage', {
                          spent: format.money(b.spent_micros),
                          amount: format.money(b.amount_micros),
                          percent: format.number(Math.round(b.percent)),
                        })}
                      </Text>
                    }
                    trail={
                      b.state === 'spent' ? (
                        <Chip state="foul">{t('control.budgets.spent')}</Chip>
                      ) : b.state === 'warned' ? (
                        <Chip state="watch">{t('control.budgets.warn')}</Chip>
                      ) : null
                    }
                  />
                ))}
              </List>
            )
          }
        </Reading>

        <Row wrap gap={12}>
          <Select
            label={t('control.budgets.subject')}
            value={subject}
            onChange={(next) => setSubject(next as typeof subject)}
            closeLabel={t('control.directives.close')}
            options={[
              { value: 'organization', label: t(budgetSubjectWords.organization) },
              { value: 'product', label: t(budgetSubjectWords.product) },
              { value: 'campaign', label: t(budgetSubjectWords.campaign) },
              { value: 'agent', label: t(budgetSubjectWords.agent) },
              { value: 'connection', label: t(budgetSubjectWords.connection) },
            ]}
            anchor="budget-subject"
          />
          <Select
            label={t('control.budgets.period')}
            value={period}
            onChange={(next) => setPeriod(next as typeof period)}
            closeLabel={t('control.directives.close')}
            options={[
              { value: 'day', label: t(budgetPeriodWords.day) },
              { value: 'month', label: t(budgetPeriodWords.month) },
            ]}
            anchor="budget-period"
          />
          <Field label={t('control.budgets.amount')}>
            <Input type="number" value={amount} onChange={setAmount} anchor="budget-amount" />
          </Field>
        </Row>
        <ActButton
          act={setBudget}
          input={{
            subject,
            period,
            amount_micros: parsed,
          }}
          label={t('control.budgets.submit')}
          kind="danger"
          disabled={parsed === null}
          anchor="budget-submit"
          done={t('control.budgets.done')}
        />
      </Stack>
    </Card>
  );
}

export function LedgerCard({
  read,
  groupBy,
  onGroupChange,
}: {
  read: ReadLike<LedgerData>;
  groupBy: LedgerGroup;
  onGroupChange: (next: LedgerGroup) => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const exportLedger = useAct('org.export_start', {});

  const columns: Column<LedgerData['rows'][number]>[] = [
    {
      key: 'name',
      head: t('control.ledger.col.name'),
      cell: (row) => row.agent_name ?? row.product?.name ?? row.run_id ?? row.day ?? '—',
      text: (row) => row.agent_name ?? row.product?.name ?? row.run_id ?? row.day ?? '',
    },
    {
      key: 'provider',
      head: t('control.ledger.col.provider'),
      cell: (row) => row.provider,
      text: (row) => row.provider,
    },
    {
      key: 'tier',
      head: t('control.ledger.col.tier'),
      cell: (row) => row.tier ?? t('control.ledger.tier_none'),
      text: (row) => row.tier ?? t('control.ledger.tier_none'),
    },
    {
      key: 'calls',
      head: t('control.ledger.col.calls'),
      numeric: true,
      cell: (row) => format.number(row.calls),
      text: (row) => String(row.calls),
    },
    {
      key: 'cost',
      head: t('control.ledger.col.cost'),
      numeric: true,
      cell: (row) => format.money(row.cost_micros),
      text: (row) => format.money(row.cost_micros),
    },
  ];

  return (
    <Card
      level={2}
      title={t('control.ledger.title')}
      note={t('control.ledger.sub')}
      anchor="ledger"
      actions={
        <Row wrap gap={8}>
          <ActButton
            act={exportLedger}
            input={{ records: ['model_calls'], format: 'csv' }}
            label={t('control.ledger.export')}
            size="small"
            anchor="ledger-export"
            elsewhere
          />
          <Button label={t('control.ledger.open_data')} size="small" kind="ghost" href={go.to('Data', {})} />
        </Row>
      }
    >
      <Stack gap={12}>
        <ActAnswer
          act={exportLedger}
          label={t('control.ledger.export')}
          done={t('control.ledger.export_done')}
        />
        <Segments<LedgerGroup>
          label={t('control.ledger.group_by')}
          value={groupBy}
          onChange={onGroupChange}
          anchor="ledger-group"
          options={ledgerGroupValues.map((value) => ({ value, label: t(ledgerGroupWords[value]) }))}
        />
        <Reading read={read}>
          {(data) => (
            <Stack gap={12}>
              <Row wrap gap={16}>
                <Text size="small" weight={600}>
                  {t('control.ledger.total', {
                    cost: format.money(data.total.cost_micros),
                    calls: format.number(data.total.calls),
                  })}
                </Text>
                <Text size="small" tone="dim">
                  {t('control.ledger.today', {
                    cost: format.money(data.today.cost_micros),
                    calls: format.number(data.today.calls),
                  })}
                </Text>
              </Row>

              <Row wrap gap={8}>
                {data.by_provider.map((p) => (
                  <Chip key={p.provider} state="plain">
                    {`${p.provider}: ${format.money(p.cost_micros)}`}
                  </Chip>
                ))}
                {data.by_tier.map((tier) => (
                  <Chip key={tier.tier ?? 'default'} state="plain">
                    {`${tier.tier ?? t('control.ledger.tier_none')}: ${format.money(tier.cost_micros)}`}
                  </Chip>
                ))}
              </Row>

              <Table
                label={t('control.ledger.title')}
                columns={columns}
                rows={data.rows}
                keyOf={(row) =>
                  `${row.day ?? ''}-${row.provider}-${row.tier ?? ''}-${row.agent_type ?? ''}-${row.product?.id ?? ''}-${row.run_id ?? ''}`
                }
                empty={<Empty>{t('control.ledger.empty')}</Empty>}
                minWidth={600}
              />
            </Stack>
          )}
        </Reading>
      </Stack>
    </Card>
  );
}

export function QuotasCard({ read }: { read: ReadLike<QuotaData> }) {
  const { t, format } = useWords();
  return (
    <Card level={2} title={t('control.quotas.title')}>
      <Reading read={read}>
        {(data) => (
          <Stack gap={12}>
            <Stack gap={4}>
              <Text size="small">
                {t('control.quotas.queue.runs', {
                  running: data.queues.runs.running,
                  queued: data.queues.runs.queued,
                  places: data.queues.runs.places,
                })}
              </Text>
              <Text size="small">
                {t('control.quotas.queue.waits', {
                  person: data.queues.waits.for_a_person,
                  timer: data.queues.waits.for_a_timer,
                })}
              </Text>
              <Text size="small">
                {t('control.quotas.queue.browser', {
                  held: data.queues.browser_sessions.held,
                  queued: data.queues.browser_sessions.queued,
                })}
              </Text>
              <Text size="small">
                {t('control.quotas.queue.mail', {
                  queued: data.queues.outbound_mail.queued,
                  sent: data.queues.outbound_mail.sent_today,
                  cap: data.queues.outbound_mail.cap_today,
                })}
              </Text>
              <Text size="small">
                {t('control.quotas.queue.releases', { queued: data.queues.releases.queued })}
              </Text>
              <Text size="small">
                {t('control.quotas.queue.collectors', {
                  queued: data.queues.collectors.queued,
                  today: data.queues.collectors.today,
                  failed: data.queues.collectors.failed_today,
                })}
              </Text>
              <Text size="small">
                {t('control.quotas.queue.samples', { open: data.queues.answer_samples.open })}
              </Text>
            </Stack>

            {data.quotas.length === 0 ? (
              <Empty>{t('control.quotas.empty')}</Empty>
            ) : (
              <List label={t('control.quotas.title')}>
                {data.quotas.map((q) => (
                  <ListRow
                    key={`${q.provider}-${q.what}-${q.connection_id ?? 'org'}`}
                    title={`${q.name} · ${q.what}`}
                    anchor={`quota-${q.provider}`}
                    trail={
                      <Text size="small" tone={q.used === null ? 'dim' : 'ink'}>
                        {q.used === null
                          ? t('control.quotas.not_reported')
                          : q.limit === null
                            ? format.number(q.used)
                            : `${format.number(q.used)} / ${format.number(q.limit)}`}
                      </Text>
                    }
                  />
                ))}
              </List>
            )}
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

export function ShowingLevelCard({ read }: { read: ReadLike<PrefsData> }) {
  const { t } = useWords();
  const setPrefs = useAct('gui.prefs_set', {
    refresh: ['gui.prefs_get'],
    shows: (change) => [
      { operation: 'gui.prefs_get', change: (now) => ({ ...now, ...change }) as typeof now },
    ],
  });

  return (
    <Card level={2} title={t('control.showing.title')} note={t('control.showing.sub')}>
      <Reading read={read}>
        {(prefs) => (
          <Stack gap={8}>
            <Segments
              label={t('control.showing.title')}
              value={prefs.showing_level}
              onChange={(next) => {
                void setPrefs.act({ showing_level: next as PrefsData['showing_level'] });
              }}
              anchor="showing-level"
              options={showingOptions.map((value) => ({
                value,
                label: t(showingWords[value]),
                call: { operation: 'gui.prefs_set', input: { showing_level: value } },
              }))}
            />
            <ActAnswer act={setPrefs} label={t('control.showing.title')} done={t('control.showing.done')} />
          </Stack>
        )}
      </Reading>
    </Card>
  );
}
