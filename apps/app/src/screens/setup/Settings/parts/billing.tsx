/** Billing section: plan, state, limits, changes, payment portal, and paged invoices. NimerPay plan section 5.1. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Facts,
  Field,
  Input,
  Link,
  Note,
  Progress,
  Row,
  Select,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useState } from 'react';

const { useRead, useReadPages, useAct } = screenHooks('Settings');

type BillingData = DataOf<'main', 'billing.get'>;
type Price = BillingData['plan']['prices'][number];
type LimitUse = BillingData['limits'][number];
type OfferedPlan = BillingData['other_plans'][number];
type Invoice = DataOf<'main', 'billing.invoice_list'>['items'][number];
type Per = 'month' | 'year';

const taxWord = (taxIncluded: boolean | null) =>
  taxIncluded === true
    ? ('settings.billing.tax.included' as const)
    : taxIncluded === false
      ? ('settings.billing.tax.added' as const)
      : ('settings.billing.tax.unknown' as const);

const taxIncludedFromPrice = (tax: Price['tax']): boolean | null =>
  tax === 'included' ? true : tax === 'added' ? false : null;

const perWord = {
  month: 'settings.billing.per.month',
  year: 'settings.billing.per.year',
} as const satisfies Record<Per, string>;

const stateWords = {
  none: 'settings.billing.state.none',
  trialing: 'settings.billing.state.trialing',
  active: 'settings.billing.state.active',
  past_due: 'settings.billing.state.past_due',
  paused: 'settings.billing.state.paused',
  canceled: 'settings.billing.state.canceled',
  ended: 'settings.billing.state.ended',
} as const satisfies Record<BillingData['payment']['state'], string>;

const invoiceStateWords = {
  open: 'settings.billing.invoices.state.open',
  paid: 'settings.billing.invoices.state.paid',
  partly_refunded: 'settings.billing.invoices.state.partly_refunded',
  refunded: 'settings.billing.invoices.state.refunded',
  uncollectible: 'settings.billing.invoices.state.uncollectible',
} as const satisfies Record<Invoice['state'], string>;

const limitStateWords = {
  open: 'settings.billing.limits.state.open',
  reached: 'settings.billing.limits.state.reached',
  over: 'settings.billing.limits.state.over',
} as const satisfies Record<LimitUse['state'], string>;

const priceAnswerWords = {
  agreed: 'settings.billing.price_change.answer.agreed',
  declined: 'settings.billing.price_change.answer.declined',
  no_answer: 'settings.billing.price_change.answer.no_answer',
} as const satisfies Record<'agreed' | 'declined' | 'no_answer', string>;

const formatCents = (cents: number, currency: string, format: ReturnType<typeof useWords>['format']) =>
  format.money(cents * 10_000, currency);

function readHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value === '' || !URL.canParse(value)) return null;
  const parsed = new URL(value);
  return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === ''
    ? parsed.href
    : null;
}

const formatLimit = (
  value: number,
  unit: 'count' | 'micros' | 'bytes',
  t: ReturnType<typeof useWords>['t'],
  format: ReturnType<typeof useWords>['format'],
): string => {
  if (unit === 'micros') return format.money(value);
  if (unit === 'bytes') {
    return t('settings.billing.limits.mb', { value: format.number(Math.round(value / (1024 * 1024))) });
  }
  return format.number(value);
};

export function BillingSection() {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const billing = useRead('billing.get', {}, { events: ['billing.*'] });
  const invoices = useReadPages('billing.invoice_list', { limit: 20 }, { events: ['billing.*'] });

  const [agentPortalUrl, setAgentPortalUrl] = useState<string | null>(null);
  const portalAct = useAct('billing.portal_open', {
    forgets: true,
    forgetsAnswer: true,
    refresh: ['billing.get'],
    onDone: (data) => {
      const safeUrl = readHttpsUrl(data.url);
      if (safeUrl === null) {
        setAgentPortalUrl(null);
        return;
      }
      if (data.opens === 'settings') {
        setAgentPortalUrl(safeUrl);
        return;
      }
      setAgentPortalUrl(null);
      void platform.outside.go(safeUrl);
    },
  });
  const planChangeAct = useAct('billing.plan_change', {
    refresh: ['billing.get', 'billing.invoice_list'],
  });
  const cancelAct = useAct('billing.cancel', {
    refresh: ['billing.get', 'billing.invoice_list'],
  });

  const [perChoice, setPerChoice] = useState<Record<string, Per>>({});
  const [cancelNote, setCancelNote] = useState('');
  useHold('dirty', cancelNote.trim() !== '');

  const renderPrice = (price: Price) => {
    const amount =
      price.amount_cents === 0
        ? t('settings.billing.price_free')
        : t('settings.billing.price_per', {
            amount: formatCents(price.amount_cents, price.currency, format),
            per: t(perWord[price.per]),
          });
    return `${amount} (${t(taxWord(taxIncludedFromPrice(price.tax)))})`;
  };

  return (
    <Stack gap={16} anchor="billing">
      <Reading read={billing}>
        {(data) => {
          const { payment, plan, change, limits, other_plans, plan_waits, cancel_url, read_at } = data;
          const safeCancelUrl = readHttpsUrl(cancel_url);
          const safeAgentPortalUrl = readHttpsUrl(agentPortalUrl);
          const isInternalEmpty = payment.state === 'none' && other_plans.length === 0;
          const isRunning =
            payment.state === 'active' ||
            payment.state === 'trialing' ||
            payment.state === 'past_due' ||
            payment.state === 'paused';

          return (
            <Stack gap={16}>
              <Card
                level={2}
                title={t('settings.billing.title')}
                anchor="billing-card"
                actions={
                  <Row gap={8}>
                    {payment.is_test ? <Chip state="watch">{t('settings.billing.is_test')}</Chip> : null}
                    <Tag>
                      {isInternalEmpty ? t('settings.billing.internal_badge') : t(stateWords[payment.state])}
                    </Tag>
                  </Row>
                }
                footer={
                  <Row justify="spread" wrap gap={12}>
                    <Text size="tiny" tone="faint">
                      {t('settings.billing.read_at', { at: format.dateTime(read_at) })}
                    </Text>
                    {safeCancelUrl === null ? null : (
                      <Link href={safeCancelUrl}>{t('settings.billing.cancel_public')}</Link>
                    )}
                  </Row>
                }
              >
                <Stack gap={12}>
                  {payment.is_test ? (
                    <Note state="watch" title={t('settings.billing.is_test')} anchor="billing-test-note" />
                  ) : null}

                  {plan_waits === null ? null : (
                    <Note
                      state="sea"
                      anchor="billing-plan-waits"
                      title={t('settings.billing.plan_waits', {
                        name: plan_waits.name,
                        current: plan.name,
                      })}
                    />
                  )}

                  {change === null ? null : change.state === 'to_pay' ? (
                    <Note
                      state="magenta"
                      anchor="billing-to-pay"
                      title={t('settings.billing.change.to_pay.title', {
                        name: change.to?.name ?? plan.name,
                      })}
                      actions={
                        <ActButton
                          act={portalAct}
                          input={{}}
                          label={t('settings.billing.change.to_pay.go')}
                          kind="ink"
                          anchor="billing-go-to-payment"
                          elsewhere
                        />
                      }
                    >
                      <Stack gap={4}>
                        {change.until === null ? null : (
                          <Text size="small">
                            {t('settings.billing.change.to_pay.until', {
                              at: format.dateTime(change.until),
                            })}
                          </Text>
                        )}
                        {change.note === null ? null : <Text size="small">{change.note}</Text>}
                        <Text size="small" tone="dim">
                          {t('settings.billing.change.to_pay.return_hint')}
                        </Text>
                      </Stack>
                    </Note>
                  ) : change.state === 'waiting' ? (
                    <Note
                      state="sea"
                      anchor="billing-change-waiting"
                      title={
                        change.changes === 'end'
                          ? t('settings.billing.change.waiting_end.title')
                          : t('settings.billing.change.waiting.title', {
                              name: change.to?.name ?? plan.name,
                            })
                      }
                    />
                  ) : (
                    <Note
                      state="foul"
                      anchor="billing-change-refused"
                      title={t('settings.billing.change.refused.title')}
                    >
                      {change.note === null ? null : <Text size="small">{change.note}</Text>}
                    </Note>
                  )}

                  {payment.unpaid === null ? null : (
                    <Note
                      state="foul"
                      anchor="billing-unpaid"
                      title={t('settings.billing.unpaid.title')}
                      actions={
                        <ActButton
                          act={portalAct}
                          input={{ part: 'cards' }}
                          label={t('settings.billing.unpaid.save_card')}
                          kind="ink"
                          anchor="billing-save-card"
                          elsewhere
                        />
                      }
                    >
                      <Stack gap={4}>
                        <Text size="small">
                          {t('settings.billing.unpaid.amount', {
                            amount: formatCents(payment.unpaid.amount_cents, payment.unpaid.currency, format),
                            tax: t(taxWord(payment.unpaid.tax_included)),
                          })}
                        </Text>
                        <Text size="small">
                          {payment.unpaid.is_being_tried
                            ? t('settings.billing.unpaid.trying')
                            : payment.unpaid.next_try_on === null
                              ? t('settings.billing.unpaid.no_more')
                              : t('settings.billing.unpaid.next_try', {
                                  day: format.day(payment.unpaid.next_try_on),
                                })}
                        </Text>
                        {payment.access_ends_on === null ? null : (
                          <Text size="small">
                            {t('settings.billing.access_ends_on', {
                              day: format.day(payment.access_ends_on),
                            })}
                          </Text>
                        )}
                      </Stack>
                    </Note>
                  )}

                  {payment.state === 'paused' ? (
                    <Note
                      state="watch"
                      anchor="billing-paused"
                      title={t('settings.billing.paused.title')}
                      actions={
                        <ActButton
                          act={portalAct}
                          input={{ part: 'plan' }}
                          label={t('settings.billing.portal.plan')}
                          anchor="billing-paused-manage"
                          elsewhere
                        />
                      }
                    >
                      <Text size="small">{t('settings.billing.paused.about')}</Text>
                    </Note>
                  ) : null}

                  <Col gap={4}>
                    <Text size="tiny" tone="faint">
                      {t('settings.billing.plan_label')}
                    </Text>
                    <Text weight={600} size="large">
                      {plan.name}
                    </Text>
                    {isInternalEmpty ? (
                      <Stack gap={2}>
                        <Text>{t('settings.billing.internal_none')}</Text>
                        <Text size="small" tone="dim">
                          {t('settings.billing.internal_about')}
                        </Text>
                      </Stack>
                    ) : null}
                    {plan.prices.map((price) => (
                      <Text key={`${price.currency}-${price.per}`} size="small" face="mono">
                        {renderPrice(price)}
                      </Text>
                    ))}
                  </Col>

                  {payment.next_invoice === null ? null : (
                    <Text size="small">
                      {t('settings.billing.next_invoice', {
                        day: format.day(payment.next_invoice.on),
                        amount: formatCents(
                          payment.next_invoice.amount_cents,
                          payment.next_invoice.currency,
                          format,
                        ),
                        tax: t(taxWord(payment.next_invoice.tax_included)),
                      })}
                    </Text>
                  )}

                  {payment.ends_with_period && plan.ends_on !== null ? (
                    <Row wrap gap={12} align="center">
                      <Text size="small" tone="foul">
                        {t('settings.billing.ends_with_period', { day: format.day(plan.ends_on) })}
                      </Text>
                      {plan.may_start ? (
                        <ActButton
                          act={planChangeAct}
                          input={{
                            plan: plan.key,
                            ...(plan.per === null ? {} : { per: plan.per }),
                          }}
                          label={t('settings.billing.keep')}
                          size="small"
                          kind="ink"
                          anchor="billing-keep"
                          elsewhere
                        />
                      ) : null}
                    </Row>
                  ) : null}

                  {payment.pending_change === null ? null : (
                    <Text size="small">
                      {t('settings.billing.pending_change', {
                        name: payment.pending_change.name,
                        per: t(perWord[payment.pending_change.per]),
                        day: format.day(payment.pending_change.on),
                      })}
                    </Text>
                  )}

                  {payment.price_change === null ? null : (
                    <Stack gap={4}>
                      <Text size="small">
                        {t('settings.billing.price_change', {
                          day: format.day(payment.price_change.on),
                          amount: formatCents(
                            payment.price_change.amount_cents,
                            payment.price_change.currency,
                            format,
                          ),
                          tax: t(taxWord(payment.price_change.tax_included)),
                        })}
                      </Text>
                      {payment.price_change.answer === null ? null : (
                        <Text size="small" tone="dim">
                          {t(priceAnswerWords[payment.price_change.answer])}
                        </Text>
                      )}
                      {payment.price_change.needs_consent ? (
                        <Row>
                          <ActButton
                            act={portalAct}
                            input={{ part: 'plan' }}
                            label={t('settings.billing.price_change.consent')}
                            size="small"
                            anchor="billing-price-consent"
                            elsewhere
                          />
                        </Row>
                      ) : null}
                    </Stack>
                  )}

                  {payment.state === 'canceled' || payment.state === 'ended' ? (
                    <Text size="small" tone="dim">
                      {plan.key === 'internal'
                        ? payment.access_ends_on === null
                          ? t('settings.billing.ended_plan_no_date')
                          : t('settings.billing.ended_plan', {
                              day: format.day(payment.access_ends_on),
                            })
                        : payment.access_ends_on === null
                          ? t('settings.billing.last_plan_no_date', { name: plan.name })
                          : t('settings.billing.last_plan', {
                              name: plan.name,
                              day: format.day(payment.access_ends_on),
                            })}
                    </Text>
                  ) : null}

                  {isRunning || payment.state === 'canceled' || payment.state === 'ended' ? (
                    <Row wrap gap={8}>
                      <ActButton
                        act={portalAct}
                        input={{}}
                        label={t('settings.billing.portal.open')}
                        size="small"
                        anchor="billing-portal-open"
                        elsewhere
                      />
                      <ActButton
                        act={portalAct}
                        input={{ part: 'cards' }}
                        label={t('settings.billing.portal.cards')}
                        size="small"
                        anchor="billing-portal-cards"
                        elsewhere
                      />
                      <ActButton
                        act={portalAct}
                        input={{ part: 'documents' }}
                        label={t('settings.billing.portal.documents')}
                        size="small"
                        anchor="billing-portal-documents"
                        elsewhere
                      />
                      <ActButton
                        act={portalAct}
                        input={{ part: 'details' }}
                        label={t('settings.billing.portal.details')}
                        size="small"
                        anchor="billing-portal-details"
                        elsewhere
                      />
                    </Row>
                  ) : null}

                  {safeAgentPortalUrl === null ? null : (
                    <Note
                      state="plain"
                      title={t('settings.billing.portal.agent_settings')}
                      anchor="billing-agent-portal-note"
                    >
                      <Link href={safeAgentPortalUrl}>{safeAgentPortalUrl}</Link>
                    </Note>
                  )}

                  <ActAnswer
                    act={portalAct}
                    label={t('settings.billing.portal.open')}
                    done={t('settings.billing.portal.opened')}
                  />
                  <ActAnswer act={planChangeAct} label={t('settings.billing.keep')} />

                  {isRunning && !payment.ends_with_period ? (
                    <Row wrap align="end" gap={12}>
                      <Field label={t('settings.billing.cancel_note')}>
                        <Input
                          value={cancelNote}
                          onChange={setCancelNote}
                          anchor="billing-cancel-note"
                          maxLength={1000}
                        />
                      </Field>
                      <ActButton
                        act={cancelAct}
                        input={cancelNote.trim() === '' ? {} : { note: cancelNote.trim() }}
                        label={t('settings.billing.cancel')}
                        kind="danger"
                        size="small"
                        anchor="billing-cancel"
                        done={t('settings.billing.cancel_done')}
                      />
                    </Row>
                  ) : null}
                </Stack>
              </Card>

              {limits.length === 0 ? null : (
                <Card level={2} title={t('settings.billing.limits.title')} anchor="billing-limits">
                  <Cols min={240}>
                    {limits.map((limit) => (
                      <Stack key={limit.key} gap={6}>
                        <Row justify="spread" gap={8}>
                          <Text size="small" weight={600}>
                            {limit.name}
                          </Text>
                          <Row gap={4}>
                            {limit.set_by === 'own' ? <Tag>{t('settings.billing.limits.own')}</Tag> : null}
                            {limit.state === 'open' ? null : (
                              <Chip state="foul">{t(limitStateWords[limit.state])}</Chip>
                            )}
                          </Row>
                        </Row>
                        {limit.value === null ? (
                          <Text size="small" tone="dim">
                            {t('settings.billing.limits.used_only', {
                              used: formatLimit(limit.used, limit.unit, t, format),
                            })}
                            {' · '}
                            {t('settings.billing.limits.none')}
                          </Text>
                        ) : (
                          <Progress
                            label={limit.name}
                            share={limit.value === 0 ? 1 : limit.used / limit.value}
                            value={t('settings.billing.limits.of', {
                              used: formatLimit(limit.used, limit.unit, t, format),
                              limit: formatLimit(limit.value, limit.unit, t, format),
                            })}
                            state={limit.state === 'open' ? 'sea' : 'foul'}
                          />
                        )}
                      </Stack>
                    ))}
                  </Cols>
                </Card>
              )}

              {other_plans.length === 0 ? null : (
                <Card level={2} title={t('settings.billing.other_plans.title')} anchor="billing-other-plans">
                  <Cols min={240}>
                    {other_plans.map((offered: OfferedPlan) => {
                      const periods = [...new Set(offered.prices.map((price) => price.per))];
                      const chosenPer: Per | undefined =
                        periods.length === 1
                          ? periods[0]
                          : periods.length > 1
                            ? (perChoice[offered.key] ?? periods[0])
                            : undefined;
                      const visiblePrices = offered.prices.filter(
                        (price) => chosenPer === undefined || price.per === chosenPer,
                      );
                      const sellersCount = new Set(visiblePrices.map((price) => price.currency)).size;
                      return (
                        <Stack key={offered.key} gap={8} anchor={`billing-plan-${offered.key}`}>
                          <Text weight={600}>{offered.name}</Text>
                          {visiblePrices.map((price) => (
                            <Text key={`${price.currency}-${price.per}`} size="small" face="mono">
                              {renderPrice(price)}
                            </Text>
                          ))}
                          {sellersCount > 1 ? (
                            <Text size="tiny" tone="faint">
                              {t('settings.billing.multi_price_note')}
                            </Text>
                          ) : null}
                          <Facts
                            items={offered.limits.map((limit) => ({
                              key: limit.key,
                              term: limit.name,
                              value:
                                limit.value === null
                                  ? t('settings.billing.limits.none')
                                  : formatLimit(limit.value, limit.unit, t, format),
                            }))}
                          />
                          {periods.length > 1 ? (
                            <Field label={t('settings.billing.other_plans.per')}>
                              <Select
                                label={t('settings.billing.other_plans.per')}
                                closeLabel={t('answer.close')}
                                value={chosenPer ?? 'month'}
                                options={periods.map((per) => ({ value: per, label: t(perWord[per]) }))}
                                anchor={`billing-plan-per-${offered.key}`}
                                onChange={(next) =>
                                  setPerChoice((previous) => ({ ...previous, [offered.key]: next }))
                                }
                              />
                            </Field>
                          ) : null}
                          <ActButton
                            act={planChangeAct}
                            input={{
                              plan: offered.key,
                              ...(chosenPer === undefined ? {} : { per: chosenPer }),
                            }}
                            label={t('settings.billing.other_plans.ask', { name: offered.name })}
                            kind="ink"
                            size="small"
                            anchor={`billing-ask-${offered.key}`}
                            done={t('settings.billing.other_plans.requested', { name: offered.name })}
                          />
                        </Stack>
                      );
                    })}
                  </Cols>
                </Card>
              )}
            </Stack>
          );
        }}
      </Reading>

      <Card
        level={2}
        title={t('settings.billing.invoices.title')}
        anchor="billing-invoices"
        actions={
          <ActButton
            act={portalAct}
            input={{ part: 'documents' }}
            label={t('settings.billing.invoices.documents_link')}
            size="small"
            kind="ghost"
            anchor="billing-invoices-docs"
            disabled={invoices.items.length === 0}
            reason={
              invoices.state === 'ready' && invoices.items.length === 0
                ? t('settings.billing.invoices.empty')
                : undefined
            }
            elsewhere
          />
        }
      >
        <ListReading read={invoices} empty={<Text tone="dim">{t('settings.billing.invoices.empty')}</Text>}>
          {(items) => (
            <Stack gap={12}>
              <Table
                label={t('settings.billing.invoices.title')}
                rows={items}
                keyOf={(row) => row.id}
                anchorOf={(row) => `invoice-${row.id}`}
                columns={[
                  {
                    key: 'number',
                    head: t('settings.billing.invoices.col.number'),
                    cell: (row) => (
                      <Text size="small" face="mono">
                        {row.number ?? t('settings.billing.invoices.no_number')}
                      </Text>
                    ),
                  },
                  {
                    key: 'date',
                    head: t('settings.billing.invoices.col.date'),
                    cell: (row) => <Text size="small">{format.date(row.made_at)}</Text>,
                  },
                  {
                    key: 'period',
                    head: t('settings.billing.invoices.col.period'),
                    cell: (row) => (
                      <Text size="small" tone="dim">
                        {row.period_from !== null && row.period_to !== null
                          ? t('settings.billing.invoices.period', {
                              from: format.day(row.period_from),
                              to: format.day(row.period_to),
                            })
                          : '—'}
                      </Text>
                    ),
                  },
                  {
                    key: 'amount',
                    head: t('settings.billing.invoices.col.amount'),
                    numeric: true,
                    cell: (row) => (
                      <Col gap={2}>
                        <Text size="small" face="mono">
                          {formatCents(row.amount_cents, row.currency, format)}
                        </Text>
                        <Text size="tiny" tone="faint">
                          {t(taxWord(row.tax_included))}
                        </Text>
                        {row.refunded_cents > 0 ? (
                          <Text size="tiny" tone="dim">
                            {t('settings.billing.invoices.refunded', {
                              amount: formatCents(row.refunded_cents, row.currency, format),
                            })}
                          </Text>
                        ) : null}
                      </Col>
                    ),
                  },
                  {
                    key: 'state',
                    head: t('settings.billing.invoices.col.state'),
                    cell: (row) => <Tag>{t(invoiceStateWords[row.state])}</Tag>,
                  },
                ]}
              />
              {!invoices.hasMore ? null : (
                <Row>
                  <Button
                    label={t('settings.billing.invoices.show_more')}
                    size="small"
                    anchor="billing-invoices-more"
                    onPress={invoices.more}
                  />
                </Row>
              )}
            </Stack>
          )}
        </ListReading>
      </Card>
    </Stack>
  );
}
