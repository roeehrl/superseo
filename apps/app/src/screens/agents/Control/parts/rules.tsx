/** Autonomy table (8 rows, per-row confirm), Breakpoints (closed list of 7), Decided without a person. 18b §2.5 & §8. */
import { ActAnswer, ActButton, ListReading, Reading } from '@superseo/screens/answer';
import { type DataOf, type InputOf, screenHooks, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { useProducts } from '@superseo/screens/shell';
import { Button, Card, Chip, Empty, Field, Input, List, ListRow, Note, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { autonomyValueWords, breakpointWords, parseUsdToMicros, type SettingsData } from './shared.ts';

const cleanAutonomyDefault = (text: string, lessonReviewLabel: string): string =>
  text
    .replaceAll('(`lesson_review`)', `(${lessonReviewLabel})`)
    .replaceAll('`lesson_review`', lessonReviewLabel);

const { useAct, useForm, useGo } = screenHooks('Control');

type ReadLike<T> = Parameters<typeof Reading<T>>[0]['read'];
type ListReadLike<Data> = Parameters<typeof ListReading<Data>>[0]['read'];

export function AutonomyCard({
  settingsRead,
  activeStandingCount,
}: {
  settingsRead: ReadLike<SettingsData>;
  activeStandingCount: number;
}) {
  const { t, format } = useWords();
  const setAutonomy = useAct('settings.autonomy_set', { refresh: ['settings.get'] });
  const [overAmount, setOverAmount] = useState('');

  const askedAutonomy = setAutonomy.asked() as InputOf<'main', 'settings.autonomy_set'> | null;
  const askedRow =
    settingsRead.state === 'ready' && askedAutonomy
      ? (settingsRead.data.autonomy.find((r) => r.row === askedAutonomy.row) ?? null)
      : null;
  const askedAction = askedAutonomy
    ? askedAutonomy.value === 'auto'
      ? t('control.autonomy.set_auto')
      : askedAutonomy.value === 'wait'
        ? t('control.autonomy.set_wait')
        : t('control.autonomy.set_default')
    : null;
  const autonomyDialogLabel =
    askedRow && askedAction
      ? t('control.autonomy.confirm_label', { action: askedAction, row: askedRow.what })
      : t('control.autonomy.title');

  const overMicros = overAmount.trim() === '' ? null : parseUsdToMicros(overAmount);

  return (
    <Card level={2} title={t('control.autonomy.title')} note={t('control.autonomy.sub')}>
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('control.autonomy.standing_kinds')}
        </Text>
        <Reading read={settingsRead}>
          {(settings) => (
            <Stack gap={8}>
              <List label={t('control.autonomy.title')}>
                {settings.autonomy.map((row) => {
                  const isApplyLesson = row.row === 'apply_lesson';
                  const isPaidCollection = row.row === 'paid_collection';
                  const effectiveOverMicros =
                    isPaidCollection && overMicros !== null && overMicros > 0 ? overMicros : row.over_micros;
                  return (
                    <ListRow
                      key={row.row}
                      title={row.what}
                      anchor={`autonomy-${row.row}`}
                      meta={
                        <Stack gap={4}>
                          <Text size="small" tone="dim">
                            {row.is_floor
                              ? t('control.autonomy.person_note', { count: activeStandingCount })
                              : cleanAutonomyDefault(
                                  row.by_default,
                                  t('control.autonomy.lesson_review_label'),
                                )}
                          </Text>
                          {row.over_micros !== null ? (
                            <Text size="small">{format.money(row.over_micros)}</Text>
                          ) : null}
                          {row.is_floor ? (
                            <Row>
                              <Chip state="magenta">{t('control.autonomy.floor_badge')}</Chip>
                            </Row>
                          ) : null}
                        </Stack>
                      }
                      trail={
                        <Row wrap gap={8} align="end">
                          {isPaidCollection && !row.is_floor ? (
                            <View style={{ width: 132 }}>
                              <Field label={t('control.autonomy.over_amount')}>
                                <Input
                                  type="number"
                                  value={overAmount}
                                  onChange={setOverAmount}
                                  placeholder={
                                    row.over_micros !== null ? String(row.over_micros / 1_000_000) : undefined
                                  }
                                  anchor="autonomy-over-amount"
                                />
                              </Field>
                            </View>
                          ) : null}
                          <Row gap={8} align="center">
                            <Chip
                              state={row.value === 'wait' ? 'watch' : row.value === 'auto' ? 'sea' : 'plain'}
                            >
                              {t(autonomyValueWords[row.value])}
                            </Chip>
                            {row.is_floor ? null : isApplyLesson ? (
                              <ActButton
                                act={setAutonomy}
                                input={{
                                  row: row.row,
                                  value: row.value === 'auto' ? 'default' : 'auto',
                                }}
                                label={t(
                                  row.value === 'auto'
                                    ? 'control.autonomy.set_default'
                                    : 'control.autonomy.set_auto',
                                )}
                                kind="danger"
                                size="small"
                                anchor={`autonomy-toggle-${row.row}`}
                                elsewhere
                              />
                            ) : (
                              <ActButton
                                act={setAutonomy}
                                input={{
                                  row: row.row,
                                  value: row.value === 'wait' ? 'default' : 'wait',
                                  ...(isPaidCollection &&
                                  row.value !== 'wait' &&
                                  effectiveOverMicros !== null &&
                                  effectiveOverMicros > 0
                                    ? { over_micros: effectiveOverMicros }
                                    : {}),
                                }}
                                label={t(
                                  row.value === 'wait'
                                    ? 'control.autonomy.set_default'
                                    : 'control.autonomy.set_wait',
                                )}
                                kind="danger"
                                size="small"
                                anchor={`autonomy-toggle-${row.row}`}
                                elsewhere
                              />
                            )}
                          </Row>
                        </Row>
                      }
                    />
                  );
                })}
              </List>
              <ActAnswer
                act={setAutonomy}
                label={autonomyDialogLabel}
                done={
                  setAutonomy.now.state === 'ok'
                    ? t('control.autonomy.done', { row: setAutonomy.now.data.what })
                    : undefined
                }
              />
            </Stack>
          )}
        </Reading>
      </Stack>
    </Card>
  );
}

export function BreakpointsCard({ settingsRead }: { settingsRead: ReadLike<SettingsData> }) {
  const { t, format } = useWords();
  const bpSet = useAct('settings.breakpoint_set', { refresh: ['settings.get'] });
  const bpRemove = useAct('settings.breakpoint_remove', { refresh: ['settings.get'] });
  const [spendAmounts, setSpendAmounts] = useState<Record<string, string>>({});

  const askedSetBp = (bpSet.asked() as InputOf<'main', 'settings.breakpoint_set'> | null)?.breakpoint;
  const askedRemoveBp = (bpRemove.asked() as InputOf<'main', 'settings.breakpoint_remove'> | null)
    ?.breakpoint;

  return (
    <Card level={2} title={t('control.breakpoints.title')} note={t('control.breakpoints.sub')}>
      <Reading read={settingsRead}>
        {(settings) => (
          <Stack gap={12}>
            <List label={t('control.breakpoints.title')}>
              {settings.breakpoints.map((bp) => {
                const rawAmount =
                  spendAmounts[bp.breakpoint] ??
                  (bp.amount_micros !== null ? String(bp.amount_micros / 1_000_000) : '10');
                const parsed = parseUsdToMicros(rawAmount);
                const bpLabel = t(breakpointWords[bp.breakpoint]);
                return (
                  <ListRow
                    key={bp.breakpoint}
                    title={bpLabel}
                    anchor={`breakpoint-${bp.breakpoint}`}
                    meta={
                      <Stack gap={4}>
                        <Text size="small" tone="dim">
                          {bp.does}
                        </Text>
                        {bp.amount_micros !== null ? (
                          <Text size="small">{format.money(bp.amount_micros)}</Text>
                        ) : null}
                      </Stack>
                    }
                    trail={
                      <Row wrap gap={8} align="end">
                        {bp.takes_amount ? (
                          <View style={{ width: 132 }}>
                            <Field label={t('control.breakpoints.amount')}>
                              <Input
                                type="number"
                                value={rawAmount}
                                onChange={(next) =>
                                  setSpendAmounts((prev) => ({ ...prev, [bp.breakpoint]: next }))
                                }
                                anchor={`bp-amount-${bp.breakpoint}`}
                              />
                            </Field>
                          </View>
                        ) : null}
                        <Row gap={8} align="center">
                          <Chip state={bp.is_on ? 'watch' : 'plain'}>
                            {t(bp.is_on ? 'control.breakpoints.on' : 'control.breakpoints.off')}
                          </Chip>
                          {bp.is_on && bp.takes_amount ? (
                            <ActButton
                              act={bpSet}
                              input={{
                                breakpoint: bp.breakpoint,
                                ...(parsed !== null && parsed > 0 ? { amount_micros: parsed } : {}),
                              }}
                              label={t('control.breakpoints.update_amount')}
                              size="small"
                              disabled={parsed === null || parsed <= 0}
                              anchor={`bp-update-${bp.breakpoint}`}
                              elsewhere
                            />
                          ) : null}
                          {bp.is_on ? (
                            <ActButton
                              act={bpRemove}
                              input={{ breakpoint: bp.breakpoint }}
                              label={t('control.breakpoints.turn_off')}
                              kind="danger"
                              size="small"
                              anchor={`bp-off-${bp.breakpoint}`}
                              elsewhere
                            />
                          ) : (
                            <ActButton
                              act={bpSet}
                              input={{
                                breakpoint: bp.breakpoint,
                                ...(bp.takes_amount && parsed !== null && parsed > 0
                                  ? { amount_micros: parsed }
                                  : {}),
                              }}
                              label={t('control.breakpoints.turn_on')}
                              size="small"
                              disabled={bp.takes_amount && (parsed === null || parsed <= 0)}
                              anchor={`bp-on-${bp.breakpoint}`}
                              elsewhere
                            />
                          )}
                        </Row>
                      </Row>
                    }
                  />
                );
              })}
            </List>
            <ActAnswer
              act={bpSet}
              label={
                askedSetBp
                  ? `${t('control.breakpoints.turn_on')}: ${t(breakpointWords[askedSetBp])}`
                  : t('control.breakpoints.turn_on')
              }
              done={t('control.breakpoints.done_on')}
            />
            <ActAnswer
              act={bpRemove}
              label={
                askedRemoveBp
                  ? `${t('control.breakpoints.turn_off')}: ${t(breakpointWords[askedRemoveBp])}`
                  : t('control.breakpoints.turn_off')
              }
              done={t('control.breakpoints.done_off')}
            />
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

function DefaultWaitForm({ initialHours }: { initialHours: number }) {
  const { t } = useWords();
  const form = useForm('settings.default_wait_set', {
    initial: { default_wait_hours: initialHours },
    source: { default_wait_hours: initialHours },
    refresh: ['settings.get', 'decision.list'],
  });
  const waitField = form.field('default_wait_hours');

  return (
    <Stack gap={8}>
      <ChangedNote changed={form.changed} labels={{ default_wait_hours: t('control.decided.wait_label') }} />
      <Row wrap gap={12}>
        <Field label={t('control.decided.wait_label')} error={waitField.error}>
          <Input
            type="number"
            value={waitField.value === undefined ? '' : String(waitField.value)}
            onChange={(next) => {
              const trimmed = next.trim();
              if (trimmed === '') {
                waitField.onChange(undefined);
                return;
              }
              const parsed = Number.parseInt(trimmed, 10);
              waitField.onChange(Number.isFinite(parsed) ? parsed : (trimmed as unknown as number));
            }}
            anchor="default-wait"
          />
        </Field>
        <ActButton
          form={form}
          label={t('control.decided.wait_submit')}
          kind="danger"
          anchor="default-wait-submit"
          done={
            form.act.now.state === 'ok'
              ? t('control.decided.wait_done', { hours: form.act.now.data.default_wait_hours })
              : undefined
          }
        />
      </Row>
    </Stack>
  );
}

export function DecidedWithoutYouCard({
  settingsRead,
  decisionsRead,
}: {
  settingsRead: ReadLike<SettingsData>;
  decisionsRead: ListReadLike<DataOf<'main', 'decision.list'>>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const products = useProducts();
  const currentWait = settingsRead.state === 'ready' ? settingsRead.data.default_wait_hours : 24;

  const targetForDecision = (d: DataOf<'main', 'decision.list'>['items'][number]) => {
    const productKey =
      d.product_id !== null ? (products.data?.items.find((p) => p.id === d.product_id)?.key ?? null) : null;
    switch (d.record_kind) {
      case 'revision':
        return {
          label: t('control.decided.open_revision'),
          href: go.to('Revision', { revision: d.record_id }),
        };
      case 'org_lesson':
        return { label: t('control.decided.open_lesson'), href: go.to('Lessons', { lesson: d.record_id }) };
      case 'plan_item':
        return productKey !== null
          ? {
              label: t('control.decided.open_plan'),
              href: go.to('ProductPlan', { product: productKey, item: d.record_id }),
            }
          : { label: t('control.decided.open_approvals'), href: go.to('Approvals', {}) };
      case 'campaign':
        return productKey !== null
          ? {
              label: t('control.decided.open_campaign'),
              href: go.to('Campaign', { product: productKey, campaign: d.record_id }),
            }
          : { label: t('control.decided.open_approvals'), href: go.to('Approvals', {}) };
      case 'audience':
        return {
          label: t('control.decided.open_leads'),
          href: productKey !== null ? go.to('Leads', { product: productKey }) : go.to('Leads', {}),
        };
      case 'prompt_set':
        return productKey !== null
          ? {
              label: t('control.decided.open_prompt_set'),
              href: go.to('AnswerPrompt', { product: productKey }),
            }
          : { label: t('control.decided.open_approvals'), href: go.to('Approvals', {}) };
      case 'product_profile':
        return productKey !== null
          ? {
              label: t('control.decided.open_profile'),
              href: go.to('ProductProfile', { product: productKey }),
            }
          : { label: t('control.decided.open_approvals'), href: go.to('Approvals', {}) };
    }
  };

  return (
    <Card level={2} title={t('control.decided.title')} anchor="decided">
      <Stack gap={16}>
        {settingsRead.state === 'ready' ? (
          <DefaultWaitForm initialHours={settingsRead.data.default_wait_hours} />
        ) : null}

        {currentWait === 0 ? <Note state="watch" title={t('control.decided.at_zero')} /> : null}

        <ListReading read={decisionsRead} empty={<Empty>{t('control.decided.waiting_empty')}</Empty>}>
          {(decisions) => {
            const waitingDecisions = decisions.filter((d) => d.state === 'waiting');
            if (waitingDecisions.length === 0) {
              return <Empty>{t('control.decided.waiting_empty')}</Empty>;
            }
            return (
              <List label={t('control.decided.title')}>
                {waitingDecisions.map((d) => {
                  const target = targetForDecision(d);
                  return (
                    <ListRow
                      key={d.id}
                      title={d.title}
                      meta={
                        <Text size="small" tone="dim">
                          {d.answer_by
                            ? `${d.says} · ${t('control.decided.answer_by', { at: format.dateTime(d.answer_by) })}`
                            : d.says}
                        </Text>
                      }
                      trail={<Button label={target.label} size="small" kind="ghost" href={target.href} />}
                    />
                  );
                })}
              </List>
            );
          }}
        </ListReading>

        <Text size="small" tone="dim">
          {t('control.decided.always_waits')}
        </Text>
      </Stack>
    </Card>
  );
}
