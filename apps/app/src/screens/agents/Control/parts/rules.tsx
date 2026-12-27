/** Autonomy table (8 rows, per-row confirm), Breakpoints (closed list of 7), Decided without a person. 18b §2.5 & §8. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Chip, Empty, Field, Input, List, ListRow, Note, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { autonomyValueWords, type DecisionRow, parseUsdToMicros, type SettingsData } from './shared.ts';

const { useAct, useGo } = screenHooks('Control');

type ReadLike<T> = Parameters<typeof Reading<T>>[0]['read'];

export function AutonomyCard({
  settingsRead,
  activeStandingCount,
}: {
  settingsRead: ReadLike<SettingsData>;
  activeStandingCount: number;
}) {
  const { t } = useWords();
  const setAutonomy = useAct('settings.autonomy_set', { refresh: ['settings.get'] });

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
                              : row.by_default}
                          </Text>
                          {row.is_floor ? (
                            <Row>
                              <Chip state="magenta">{t('control.autonomy.floor_badge')}</Chip>
                            </Row>
                          ) : null}
                        </Stack>
                      }
                      trail={
                        <Row wrap gap={8}>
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
                      }
                    />
                  );
                })}
              </List>
              <ActAnswer
                act={setAutonomy}
                label={t('control.autonomy.title')}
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
  const [spendAmount, setSpendAmount] = useState('10');

  return (
    <Card level={2} title={t('control.breakpoints.title')} note={t('control.breakpoints.sub')}>
      <Reading read={settingsRead}>
        {(settings) => (
          <Stack gap={12}>
            <List label={t('control.breakpoints.title')}>
              {settings.breakpoints.map((bp) => {
                const parsed = parseUsdToMicros(spendAmount);
                return (
                  <ListRow
                    key={bp.breakpoint}
                    title={bp.breakpoint}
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
                      <Row wrap gap={8}>
                        <Chip state={bp.is_on ? 'watch' : 'plain'}>
                          {t(bp.is_on ? 'control.breakpoints.on' : 'control.breakpoints.off')}
                        </Chip>
                        {bp.takes_amount && !bp.is_on ? (
                          <Field label={t('control.breakpoints.amount')}>
                            <Input
                              type="number"
                              value={spendAmount}
                              onChange={setSpendAmount}
                              anchor={`bp-amount-${bp.breakpoint}`}
                            />
                          </Field>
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
                    }
                  />
                );
              })}
            </List>
            <ActAnswer
              act={bpSet}
              label={t('control.breakpoints.turn_on')}
              done={t('control.breakpoints.done_on')}
            />
            <ActAnswer
              act={bpRemove}
              label={t('control.breakpoints.turn_off')}
              done={t('control.breakpoints.done_off')}
            />
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

export function DecidedWithoutYouCard({
  settingsRead,
  decisions,
}: {
  settingsRead: ReadLike<SettingsData>;
  decisions: readonly DecisionRow[];
}) {
  const { t, format } = useWords();
  const go = useGo();
  const setWait = useAct('settings.default_wait_set', { refresh: ['settings.get', 'decision.list'] });
  const initialHours = settingsRead.state === 'ready' ? String(settingsRead.data.default_wait_hours) : '24';
  const [hours, setHours] = useState(initialHours);
  const parsed = Number.parseInt(hours, 10);
  const valid = Number.isFinite(parsed) && parsed >= 0 && parsed <= 168;

  const waitingDecisions = decisions.filter((d) => d.state === 'waiting');
  const currentWait = settingsRead.state === 'ready' ? settingsRead.data.default_wait_hours : 24;

  return (
    <Card level={2} title={t('control.decided.title')} anchor="decided">
      <Stack gap={16}>
        <Row wrap gap={12}>
          <Field label={t('control.decided.wait_label')}>
            <Input type="number" value={hours} onChange={setHours} anchor="default-wait" />
          </Field>
          <ActButton
            act={setWait}
            input={{ default_wait_hours: valid ? parsed : 24 }}
            label={t('control.decided.wait_submit')}
            kind="danger"
            disabled={!valid}
            anchor="default-wait-submit"
            done={
              setWait.now.state === 'ok'
                ? t('control.decided.wait_done', { hours: setWait.now.data.default_wait_hours })
                : undefined
            }
          />
        </Row>

        {currentWait === 0 ? (
          <Note state="watch" title={t('control.decided.at_zero')} />
        ) : waitingDecisions.length === 0 ? (
          <Empty>{t('control.decided.waiting_empty')}</Empty>
        ) : (
          <List label={t('control.decided.title')}>
            {waitingDecisions.map((d) => (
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
                trail={
                  <Button
                    label={t('control.standing.open')}
                    size="small"
                    kind="ghost"
                    href={go.to('Approvals', {})}
                  />
                }
              />
            ))}
          </List>
        )}

        <Text size="small" tone="dim">
          {t('control.decided.always_waits')}
        </Text>
      </Stack>
    </Card>
  );
}
