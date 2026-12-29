/** Directives, Budgets, Cost ledger, Queues/Quotas, and Showing level cards for Control. 18b §2.5. */
import { orchestratorDayBudgetMicros } from '@superseo/api-contract/manifest/agents';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type InputOf, screenHooks, useWords } from '@superseo/screens/define';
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
  Note,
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
  directiveKindWords,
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

type BudgetSubject = 'organization' | 'product' | 'campaign' | 'agent' | 'connection';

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
  const setDirective = useAct('agent.directive_set', {
    refresh: ['agent.get'],
    onDone: () => setText(''),
  });
  const liftDirective = useAct('agent.directive_set', { refresh: ['agent.get'] });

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
              <Stack gap={8}>
                <List label={t('control.directives.title')}>
                  {directives.map((d) => {
                    const kindLabel = t(directiveKindWords[d.kind]);
                    const needsReplaces = d.kind === 'hold' || d.kind === 'ask';
                    return (
                      <ListRow
                        key={d.id}
                        title={kindLabel}
                        meta={
                          <Text size="small" tone="dim">
                            {String(d.payload.text ?? d.payload.share ?? '')}
                          </Text>
                        }
                        trail={
                          <ActButton
                            act={liftDirective}
                            input={{
                              product_id: d.product_id,
                              kind: d.kind,
                              lift: true,
                              ...(needsReplaces ? { replaces: d.id } : {}),
                            }}
                            label={t('control.directives.lift')}
                            name={t('control.directives.lift_named', { kind: kindLabel })}
                            kind="ghost"
                            size="small"
                            anchor={`directive-lift-${d.id}`}
                            elsewhere
                          />
                        }
                      />
                    );
                  })}
                </List>
                <ActAnswer
                  act={liftDirective}
                  label={t('control.directives.lift')}
                  done={t('control.directives.lifted')}
                />
              </Stack>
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
              { value: 'budget_share', label: t(directiveKindWords.budget_share) },
              { value: 'focus', label: t(directiveKindWords.focus) },
              { value: 'hold', label: t(directiveKindWords.hold) },
              { value: 'ask', label: t(directiveKindWords.ask) },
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

export function BudgetsCard({
  read,
  products,
}: {
  read: ReadLike<BudgetData>;
  products: readonly ProductRow[];
}) {
  const { t, format } = useWords();
  const setBudget = useAct('budget.set', { refresh: ['budget.get', 'run.list'] });
  const removeBudget = useAct('budget.set', { refresh: ['budget.get', 'run.list'] });
  const [subject, setSubject] = useState<BudgetSubject>('organization');
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [period, setPeriod] = useState<'day' | 'month'>('day');
  const [amount, setAmount] = useState('25');

  const parsed = parseUsdToMicros(amount);
  const budgets = read.state === 'ready' ? read.data.budgets : [];

  const targetOptionsFor = (targetSubject: BudgetSubject): { value: string; label: string }[] => {
    if (targetSubject === 'organization') return [];
    if (targetSubject === 'product') return products.map((p) => ({ value: p.id, label: p.name }));
    const seen = new Map<string, string>();
    for (const b of budgets) {
      if (b.subject === targetSubject && b.subject_id !== null && !seen.has(b.subject_id)) {
        seen.set(b.subject_id, b.name);
      }
    }
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  };

  const subjectOptions: { value: BudgetSubject; label: string }[] = [
    { value: 'organization', label: t(budgetSubjectWords.organization) },
    ...(products.length > 0 ? [{ value: 'product' as const, label: t(budgetSubjectWords.product) }] : []),
    ...(['campaign', 'agent', 'connection'] as const)
      .filter((s) => targetOptionsFor(s).length > 0)
      .map((s) => ({ value: s, label: t(budgetSubjectWords[s]) })),
  ];

  const targetOptions = targetOptionsFor(subject);
  const chosenSubjectId =
    subject === 'organization'
      ? null
      : subjectId !== null && targetOptions.some((o) => o.value === subjectId)
        ? subjectId
        : (targetOptions[0]?.value ?? null);
  const effectivePeriod: 'day' | 'month' = subject === 'connection' ? 'month' : period;
  const needsTarget = subject !== 'organization';
  const canSubmit = parsed !== null && (!needsTarget || chosenSubjectId !== null);

  const removingInput = removeBudget.asked() as InputOf<'main', 'budget.set'> | null;
  const removingBudget =
    removingInput === null
      ? null
      : (budgets.find(
          (b) =>
            b.subject === removingInput.subject &&
            (b.subject_id ?? undefined) === removingInput.subject_id &&
            b.period === removingInput.period,
        ) ?? null);

  const subjectCounts = new Map<string, number>();
  for (const b of budgets) {
    subjectCounts.set(b.subject, (subjectCounts.get(b.subject) ?? 0) + 1);
  }

  return (
    <Card level={2} title={t('control.budgets.title')} note={t('control.budgets.sub')}>
      <Stack gap={16}>
        <Reading read={read}>
          {(data) =>
            data.budgets.length === 0 ? (
              <Stack gap={8}>
                <Empty>{t('control.budgets.empty')}</Empty>
                <Note
                  state="plain"
                  title={t('control.budgets.fallback_note', {
                    cap: format.money(orchestratorDayBudgetMicros),
                  })}
                  anchor="budgets-fallback-note"
                />
              </Stack>
            ) : (
              <Stack gap={8}>
                <List label={t('control.budgets.title')}>
                  {data.budgets.map((b) => {
                    const anchor =
                      (subjectCounts.get(b.subject) ?? 0) > 1
                        ? `budget-${b.subject}-${b.id}`
                        : `budget-${b.subject}`;
                    return (
                      <ListRow
                        key={b.id}
                        title={`${b.name} (${t(budgetPeriodWords[b.period])})`}
                        anchor={anchor}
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
                          <Row wrap gap={8}>
                            {b.state === 'spent' ? (
                              <Chip state="foul">{t('control.budgets.spent')}</Chip>
                            ) : b.state === 'warned' ? (
                              <Chip state="watch">{t('control.budgets.warn')}</Chip>
                            ) : null}
                            <ActButton
                              act={removeBudget}
                              input={{
                                subject: b.subject,
                                ...(b.subject_id ? { subject_id: b.subject_id } : {}),
                                period: b.period,
                                amount_micros: null,
                              }}
                              label={t('control.budgets.remove')}
                              name={t('control.budgets.remove_named', { name: b.name })}
                              kind="ghost"
                              size="small"
                              anchor={`budget-remove-${b.id}`}
                              elsewhere
                            />
                          </Row>
                        }
                      />
                    );
                  })}
                </List>
                <ActAnswer
                  act={removeBudget}
                  label={
                    removingBudget
                      ? t('control.budgets.remove_named', { name: removingBudget.name })
                      : t('control.budgets.remove')
                  }
                  done={t('control.budgets.removed')}
                />
              </Stack>
            )
          }
        </Reading>

        <Row wrap gap={12}>
          <Select
            label={t('control.budgets.subject')}
            value={subject}
            onChange={(next) => {
              const nextSubject = next as BudgetSubject;
              setSubject(nextSubject);
              const nextTargets = targetOptionsFor(nextSubject);
              setSubjectId(nextTargets[0]?.value ?? null);
              if (nextSubject === 'connection') setPeriod('month');
            }}
            closeLabel={t('control.directives.close')}
            options={subjectOptions}
            anchor="budget-subject"
          />
          {needsTarget ? (
            <Select
              label={t('control.budgets.subject_id')}
              value={chosenSubjectId}
              onChange={setSubjectId}
              closeLabel={t('control.directives.close')}
              options={targetOptions}
              anchor="budget-subject-id"
            />
          ) : null}
          <Select
            label={t('control.budgets.period')}
            value={effectivePeriod}
            onChange={(next) => setPeriod(next as typeof period)}
            closeLabel={t('control.directives.close')}
            options={
              subject === 'connection'
                ? [{ value: 'month', label: t(budgetPeriodWords.month) }]
                : [
                    { value: 'day', label: t(budgetPeriodWords.day) },
                    { value: 'month', label: t(budgetPeriodWords.month) },
                  ]
            }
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
            ...(needsTarget && chosenSubjectId ? { subject_id: chosenSubjectId } : {}),
            period: effectivePeriod,
            amount_micros: parsed,
          }}
          label={t('control.budgets.submit')}
          kind="danger"
          disabled={!canSubmit}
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
      cell: (row) => formatProviderLabel(row.provider),
      text: (row) => formatProviderLabel(row.provider),
    },
    {
      key: 'tier',
      head: t('control.ledger.col.tier'),
      cell: (row) => formatTierLabel(row.tier, t),
      text: (row) => formatTierLabel(row.tier, t),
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
              {data.cut ? <Note state="watch" title={t('control.ledger.cut')} /> : null}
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
                    {`${formatProviderLabel(p.provider)}: ${format.money(p.cost_micros)}`}
                  </Chip>
                ))}
                {data.by_tier.map((tier) => (
                  <Chip key={tier.tier ?? 'default'} state="plain">
                    {`${formatTierLabel(tier.tier, t)}: ${format.money(tier.cost_micros)}`}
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

const knownProviders: Readonly<Record<string, string>> = {
  anthropic: 'Anthropic',
  gemini: 'Gemini',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  groq: 'Groq',
  xai: 'xAI',
  cohere: 'Cohere',
  google: 'Google',
  bedrock: 'AWS Bedrock',
  vertex: 'Vertex AI',
};

function formatProviderLabel(provider: string): string {
  const key = provider.trim().toLowerCase();
  const known = knownProviders[key];
  if (known !== undefined) return known;
  const spaced = provider.replaceAll(/[_-]+/g, ' ').trim();
  if (spaced === '') return provider;
  return spaced
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatTierLabel(tier: string | null, t: ReturnType<typeof useWords>['t']): string {
  if (tier === null || tier === '') return t('control.ledger.tier_none');
  if (tier === 'most_capable') return t('control.ledger.tier.most_capable');
  if (tier === 'deep') return t('control.ledger.tier.deep');
  if (tier === 'balanced') return t('control.ledger.tier.balanced');
  if (tier === 'fast') return t('control.ledger.tier.fast');
  const spaced = tier.replaceAll('_', ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function dedupeQuotaTitle(name: string, what: string): string {
  const parts = name
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const cleanName =
    parts.length === 2 && parts[0]?.toLowerCase() === parts[1]?.toLowerCase() ? (parts[0] ?? name) : name;
  const cleanWhat = what.trim().replaceAll(/\bfor organizations\b/gi, 'for your organization');
  if (cleanWhat === '' || cleanWhat.toLowerCase() === cleanName.toLowerCase()) return cleanName;
  return `${cleanName} · ${cleanWhat}`;
}

function formatQuotaValue(
  value: number,
  unit: QuotaData['quotas'][number]['unit'],
  format: ReturnType<typeof useWords>['format'],
): string {
  if (unit === 'micros') return format.money(value);
  if (unit === 'of_whole') return format.percent(value);
  return format.number(value);
}

export function QuotasCard({ read }: { read: ReadLike<QuotaData> }) {
  const { t, format } = useWords();
  return (
    <Card level={2} title={t('control.quotas.title')}>
      <Reading read={read}>
        {(data) => {
          const providerCounts = new Map<string, number>();
          for (const q of data.quotas) {
            providerCounts.set(q.provider, (providerCounts.get(q.provider) ?? 0) + 1);
          }
          return (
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
                  {data.quotas.map((q, index) => {
                    const anchor =
                      (providerCounts.get(q.provider) ?? 0) > 1
                        ? `quota-${q.provider}-${index + 1}`
                        : `quota-${q.provider}`;
                    return (
                      <ListRow
                        key={`${q.provider}-${q.what}-${q.connection_id ?? 'org'}`}
                        title={dedupeQuotaTitle(q.name, q.what)}
                        anchor={anchor}
                        trail={
                          <Text size="small" tone={q.used === null ? 'dim' : 'ink'}>
                            {q.used === null
                              ? t('control.quotas.not_reported')
                              : q.limit === null
                                ? formatQuotaValue(q.used, q.unit, format)
                                : `${formatQuotaValue(q.used, q.unit, format)} / ${formatQuotaValue(q.limit, q.unit, format)}`}
                          </Text>
                        }
                      />
                    );
                  })}
                </List>
              )}
            </Stack>
          );
        }}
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
