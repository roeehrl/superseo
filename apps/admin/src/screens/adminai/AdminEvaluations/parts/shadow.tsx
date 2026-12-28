/** Shadow run hero card and start-shadow modal (route & playbook). Chapter 18b section 5.10. */
import { modelTaskSchema } from '@superseo/api-contract/manifest/model-tasks';
import { ActButton, Reading } from '@superseo/screens/answer';
import { useReaches } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  type Column,
  Delta,
  Empty,
  Facts,
  Field,
  Input,
  Link,
  Modal,
  Note,
  Progress,
  Row,
  Segments,
  Select,
  Stack,
  Table,
  Text,
  useTheme,
} from '@superseo/ui';
import { Chart } from '@superseo/ui/charts';
import { useState } from 'react';
import {
  betterWords,
  candidateKindWords,
  howEndedWords,
  outcomeWords,
  type PlaybookType,
  playbookTypes,
  playbookWords,
  refreshShadows,
  type ShadowRun,
  type SuiteEntry,
  verdictTone,
  verdictWords,
} from './evals.ts';

const isPositiveInt = (raw: string): boolean => /^\d+$/.test(raw) && Number.parseInt(raw, 10) > 0;
const isShareInRange = (raw: string): boolean => {
  if (!/^\d+(\.\d+)?$/.test(raw)) return false;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n >= 0.001 && n <= 1;
};

const { useRead, useAct, useGo, useParams } = screenHooks('AdminEvaluations');

function ShadowBody({ data }: { data: ShadowRun }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const isOwner = useReaches('owner');
  const go = useGo();
  const { width } = useTheme();
  const [overrideReason, setOverrideReason] = useState('');

  const stopShadow = useAct('model.shadow_stop', { refresh: refreshShadows });
  const promote = useAct('model.route_set', { refresh: refreshShadows });

  const { comparison, candidate, live, promotion } = data;
  const totalGraded = comparison.graded;
  const target = totalGraded + comparison.still_needed;
  const share = target > 0 ? Math.min(1, totalGraded / target) : 0;

  const candidateVersion = candidate.route?.version ?? null;
  const promoteBlocked = promotion !== null && !promotion.is_met;
  const overrideAllowed = promotion?.missing.every((m) => m.can_be_overridden) === true;
  const canOverride = isOwner && overrideAllowed && overrideReason.trim().length > 0;
  const ownerReason = words('refused.role', { role: words.role('owner') });

  const chartValues = data.by_day.map((point) => ({
    x: new Date(`${point.day}T00:00:00Z`).getTime(),
    y: point.sampled,
  }));

  const requestColumns: readonly Column<ShadowRun['requests'][number]>[] = [
    {
      key: 'when',
      head: t('adminEvaluations.shadow.col_when'),
      cell: (row) => (
        <Text size="small" face="mono">
          {format.dateTime(row.at)}
        </Text>
      ),
    },
    {
      key: 'org',
      head: t('adminEvaluations.shadow.col_org'),
      cell: (row) => <Text size="small">{row.org_name ?? t('adminEvaluations.shadow.no_value')}</Text>,
    },
    {
      key: 'tokens',
      head: t('adminEvaluations.shadow.col_tokens'),
      numeric: true,
      cell: (row) => (
        <Text size="small" face="mono">
          {row.input_tokens === null || row.output_tokens === null
            ? t('adminEvaluations.shadow.no_value')
            : `${format.number(row.input_tokens)} / ${format.number(row.output_tokens)}`}
        </Text>
      ),
    },
    {
      key: 'better',
      head: t('adminEvaluations.shadow.col_better'),
      cell: (row) =>
        row.better === null ? (
          <Chip state="plain">{t('adminEvaluations.shadow.better_pending')}</Chip>
        ) : (
          <Chip state={row.better === 'candidate' ? 'fair' : row.better === 'live' ? 'watch' : 'plain'}>
            {t(betterWords[row.better])}
          </Chip>
        ),
    },
    {
      key: 'outcome',
      head: t('adminEvaluations.shadow.col_outcome'),
      cell: (row) => {
        const key = row.candidate_outcome;
        const word =
          key !== null && Object.hasOwn(outcomeWords, key)
            ? outcomeWords[key as keyof typeof outcomeWords]
            : undefined;
        return (
          <Text size="small">
            {key === null ? t('adminEvaluations.shadow.no_value') : word === undefined ? key : t(word)}
          </Text>
        );
      },
    },
    {
      key: 'diff',
      head: t('adminEvaluations.shadow.col_diff'),
      numeric: true,
      cell: (row) => (
        <Stack gap={2}>
          {row.cost_difference_micros === null ? (
            <Text size="tiny" tone="faint">
              {t('adminEvaluations.shadow.no_value')}
            </Text>
          ) : (
            <Delta good={row.cost_difference_micros <= 0}>{format.money(row.cost_difference_micros)}</Delta>
          )}
          {row.ms_difference === null ? null : (
            <Text size="tiny" face="mono" tone="faint">
              {`${row.ms_difference > 0 ? '+' : ''}${format.number(row.ms_difference)} ms`}
            </Text>
          )}
        </Stack>
      ),
    },
  ];

  return (
    <Card
      level={2}
      title={t('adminEvaluations.shadow.eyebrow')}
      anchor="shadow"
      actions={
        <Row wrap gap={8} align="center">
          <Chip state={verdictTone[comparison.verdict]}>{t(verdictWords[comparison.verdict])}</Chip>
          <Text face="mono" size="small">
            {data.task}
          </Text>
        </Row>
      }
      footer={<Note icon="lock">{t('adminEvaluations.shadow.safe_note')}</Note>}
    >
      <Stack gap={16}>
        <Stack gap={6}>
          <Row wrap gap={12} align="center">
            <Text size="large" weight={600} face="mono">
              {t('adminEvaluations.shadow.sampled_of', {
                sampled: format.number(comparison.sampled),
                graded: format.number(comparison.graded),
              })}
            </Text>
            {comparison.still_needed > 0 ? (
              <Text size="small" tone="watch">
                {t('adminEvaluations.shadow.still_needed', { count: comparison.still_needed })}
              </Text>
            ) : null}
          </Row>
          <Progress
            label={t('adminEvaluations.shadow.eyebrow')}
            share={share}
            value={`${totalGraded} / ${target}`}
            state={data.is_running ? 'sea' : 'fair'}
          />
          <Text size="small" tone="dim">
            {data.ended_at === null
              ? t('adminEvaluations.shadow.started', {
                  at: format.dateTime(data.started_at),
                  ends: format.dateTime(data.ends_at),
                })
              : t('adminEvaluations.shadow.ended', {
                  at: format.dateTime(data.ended_at),
                  how: data.how_ended === null ? '' : t(howEndedWords[data.how_ended]),
                })}
          </Text>
          <Text size="small" face="mono" tone="faint">
            {t('adminEvaluations.shadow.spent', {
              spent: format.money(data.spent_micros),
              ceiling: format.money(data.cost_ceiling_micros),
              share: format.percent(data.live_share),
            })}
          </Text>
        </Stack>

        <Facts
          items={[
            {
              key: 'sides',
              term: t('adminEvaluations.shadow.candidate_side', {
                kind: t(candidateKindWords[candidate.kind]),
              }),
              value: `${
                live === null
                  ? t('adminEvaluations.shadow.no_value')
                  : t('adminEvaluations.shadow.live_side', { version: live.version })
              } · ${
                candidate.kind === 'route' && candidateVersion !== null
                  ? t('adminEvaluations.shadow.candidate_route', { version: candidateVersion })
                  : candidate.kind === 'instruction'
                    ? t('adminEvaluations.shadow.candidate_instruction')
                    : t('adminEvaluations.shadow.candidate_playbook')
              }`,
            },
            {
              key: 'quality',
              term: t('adminEvaluations.shadow.quality'),
              value: `${comparison.wins} / ${comparison.ties} / ${comparison.losses}${
                comparison.win_share === null
                  ? ''
                  : ` · ${t('adminEvaluations.shadow.win_share', {
                      value: format.percent(comparison.win_share.value),
                      low: format.percent(comparison.win_share.low),
                      high: format.percent(comparison.win_share.high),
                    })}`
              }`,
            },
            {
              key: 'cost',
              term: t('adminEvaluations.shadow.cost'),
              value: (
                <Row wrap gap={8}>
                  <Text face="mono" size="small">
                    {comparison.live.cost_per_call_micros === null
                      ? t('adminEvaluations.shadow.no_value')
                      : format.money(comparison.live.cost_per_call_micros)}
                  </Text>
                  <Text face="mono" size="small">
                    {comparison.candidate.cost_per_call_micros === null
                      ? t('adminEvaluations.shadow.no_value')
                      : format.money(comparison.candidate.cost_per_call_micros)}
                  </Text>
                  {comparison.cost_difference_micros === null ? null : (
                    <Delta good={comparison.cost_difference_micros <= 0}>
                      {t('adminEvaluations.shadow.cost_diff', {
                        diff: format.money(comparison.cost_difference_micros),
                      })}
                    </Delta>
                  )}
                </Row>
              ),
            },
            {
              key: 'time',
              term: t('adminEvaluations.shadow.time'),
              value: t('adminEvaluations.shadow.time_value', {
                median:
                  comparison.candidate.median_ms === null
                    ? t('adminEvaluations.shadow.no_value')
                    : format.number(comparison.candidate.median_ms),
                p90:
                  comparison.candidate.nine_in_ten_ms === null
                    ? t('adminEvaluations.shadow.no_value')
                    : format.number(comparison.candidate.nine_in_ten_ms),
                late: format.number(comparison.candidate.late),
              }),
            },
          ]}
        />

        <Chart
          label={t('adminEvaluations.shadow.chart_label')}
          form={width === 'phone' ? 'words' : 'drawing'}
          height={150}
          series={[
            {
              id: 'sampled',
              label: t('adminEvaluations.shadow.chart_series'),
              kind: 'bar',
              tone: 'ours',
              values: chartValues,
            },
          ]}
          x={{ format: (ms) => format.day(new Date(ms).toISOString().slice(0, 10)) }}
          y={{ whole: true, format: (n) => format.number(n) }}
          words={{
            at: t('adminEvaluations.shadow.chart_axis_at'),
            gap: t('adminEvaluations.shadow.chart_gap'),
          }}
          none={{
            says: t('adminEvaluations.shadow.chart_none'),
            why: t('adminEvaluations.shadow.chart_none_why'),
          }}
          survey={{
            from: [
              {
                source: t('adminEvaluations.shadow.chart_source'),
                date: format.dateTime(data.ended_at ?? data.started_at),
              },
            ],
          }}
        />

        <Row wrap gap={8} align="end">
          {data.is_running ? (
            <ActButton
              act={stopShadow}
              input={{ shadow_run_id: data.id }}
              label={t('adminEvaluations.shadow.stop_route')}
              anchor="stop-route-shadow"
              done={t('adminEvaluations.shadow.stop_route_done')}
            />
          ) : null}
          {candidate.kind === 'route' && candidateVersion !== null && candidate.route?.state !== 'active' ? (
            <>
              <Field
                label={t('adminEvaluations.shadow.promote_override')}
                hint={isOwner ? undefined : ownerReason}
              >
                <Input
                  value={overrideReason}
                  anchor="shadow-override-reason"
                  disabled={!isOwner}
                  onChange={setOverrideReason}
                />
              </Field>
              <ActButton
                act={promote}
                input={{
                  task: data.task,
                  version: candidateVersion,
                  ...(isOwner && overrideReason.trim() !== ''
                    ? { override_reason: overrideReason.trim() }
                    : {}),
                }}
                label={t('adminEvaluations.shadow.promote', { version: candidateVersion })}
                kind="ink"
                anchor="shadow-promote"
                reason={
                  comparison.still_needed > 0
                    ? t('adminEvaluations.shadow.still_needed', { count: comparison.still_needed })
                    : promoteBlocked && !canOverride
                      ? !isOwner && overrideAllowed
                        ? ownerReason
                        : t('adminEvaluations.shadow.promote_blocked')
                      : undefined
                }
                done={t('adminEvaluations.shadow.promote_done', { version: candidateVersion })}
              />
            </>
          ) : null}
          <Link
            href={go.to('AdminRoutes', {
              task: data.task,
              ...(candidateVersion === null ? {} : { version: candidateVersion }),
            })}
          >
            {t('adminEvaluations.shadow.edit_route')}
          </Link>
        </Row>

        {data.differed_most.length === 0 ? null : (
          <Stack gap={6}>
            <Text size="small" weight={600}>
              {t('adminEvaluations.shadow.differed_title')}
            </Text>
            <Table
              label={t('adminEvaluations.shadow.differed_title')}
              columns={requestColumns}
              rows={data.differed_most}
              keyOf={(row) => `diff-${row.id}`}
            />
          </Stack>
        )}

        <Stack gap={6}>
          <Text size="small" weight={600}>
            {t('adminEvaluations.shadow.requests_title')}
          </Text>
          {data.requests.length === 0 ? (
            <Empty icon="clock">{t('adminEvaluations.shadow.requests_empty')}</Empty>
          ) : (
            <>
              <Table
                label={t('adminEvaluations.shadow.requests_title')}
                columns={requestColumns}
                rows={data.requests.slice(0, 20)}
                keyOf={(row) => row.id}
              />
              {data.requests.length > 20 ? (
                <Text size="tiny" tone="faint" anchor="shadow-requests-truncated">
                  {t('adminEvaluations.shadow.requests_showing', {
                    shown: 20,
                    total: data.requests.length,
                  })}
                </Text>
              ) : null}
            </>
          )}
        </Stack>
      </Stack>
    </Card>
  );
}

export function ShadowCard({ shadowId, task }: { shadowId: string | null; task: string | null }) {
  const { t } = useWords();
  const parsedTask = task === null ? null : modelTaskSchema.safeParse(task);
  const input =
    shadowId !== null
      ? { shadow_run_id: shadowId, requests: 50 }
      : parsedTask?.success
        ? { task: parsedTask.data, requests: 50 }
        : null;

  const read = useRead('model.shadow_get', input, { events: [] });

  if (
    input === null ||
    (shadowId === null && read.state === 'refused' && read.refusal.reason === 'not_found')
  ) {
    return (
      <Card level={2} title={t('adminEvaluations.shadow.eyebrow')} anchor="shadow">
        <Empty icon="fork">{t('adminEvaluations.shadow.none_about')}</Empty>
      </Card>
    );
  }

  return <Reading read={read}>{(data) => <ShadowBody data={data} />}</Reading>;
}

export function StartShadowModal({
  suites,
  defaultTask,
  onClose,
}: {
  suites: readonly SuiteEntry[];
  defaultTask: string | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  const [, setParams] = useParams();
  useHold('dialog', true);

  const [mode, setMode] = useState<'route' | 'playbook'>('route');
  const [task, setTask] = useState(defaultTask ?? suites[0]?.task ?? 'drafter.write');
  const [versionText, setVersionText] = useState('2');
  const [playbookType, setPlaybookType] = useState<PlaybookType>('store_app');
  const [playbookVersionText, setPlaybookVersionText] = useState('2');
  const [shareText, setShareText] = useState('0.2');
  const [ceilingText, setCeilingText] = useState('5000000');
  const [daysText, setDaysText] = useState('7');

  const startRoute = useAct('model.shadow_start', {
    refresh: refreshShadows,
    onDone: (created) => {
      setParams({ task: created.task, shadow: created.id });
      onClose();
    },
  });
  const startPlaybook = useAct('playbook.shadow_start', {
    refresh: refreshShadows,
    onDone: (created) => {
      setParams({ task: created.task, shadow: created.id });
      onClose();
    },
  });
  const stopPlaybook = useAct('playbook.shadow_stop', {
    refresh: refreshShadows,
  });

  const versionNum = Number.parseInt(versionText.trim(), 10);
  const pbVersionNum = Number.parseInt(playbookVersionText.trim(), 10);
  const shareNum = Number.parseFloat(shareText.trim());
  const ceilingNum = Number.parseInt(ceilingText.trim(), 10);
  const daysNum = Number.parseInt(daysText.trim(), 10);
  const parsedTask = modelTaskSchema.safeParse(task);

  const commonValid =
    isShareInRange(shareText.trim()) &&
    isPositiveInt(ceilingText.trim()) &&
    isPositiveInt(daysText.trim()) &&
    daysNum >= 1 &&
    daysNum <= 7;

  const routeValid = commonValid && parsedTask.success && isPositiveInt(versionText.trim());
  const pbValid = commonValid && isPositiveInt(playbookVersionText.trim());

  return (
    <Modal
      open
      title={t('adminEvaluations.start_shadow.title')}
      closeLabel={t('adminEvaluations.result.one_case_close')}
      onClose={onClose}
      anchor="start-shadow-modal"
      footer={
        <Row wrap gap={8}>
          <Button label={t('adminEvaluations.result.one_case_close')} onPress={onClose} />
          {mode === 'route' ? (
            <ActButton
              act={startRoute}
              input={{
                task: parsedTask.success ? parsedTask.data : 'drafter.write',
                version: Number.isFinite(versionNum) && versionNum > 0 ? versionNum : 1,
                live_share: Number.isFinite(shareNum) ? shareNum : 0.2,
                cost_ceiling_micros: Number.isFinite(ceilingNum) ? ceilingNum : 5_000_000,
                days: Number.isFinite(daysNum) ? daysNum : 7,
              }}
              label={t('adminEvaluations.start_shadow.submit_route')}
              kind="ink"
              anchor="submit-route-shadow"
              reason={routeValid ? undefined : t('adminEvaluations.start_shadow.invalid')}
              done={t('adminEvaluations.start_shadow.started')}
            />
          ) : (
            <>
              <ActButton
                act={stopPlaybook}
                input={{
                  product_type: playbookType,
                  version: Number.isFinite(pbVersionNum) && pbVersionNum > 0 ? pbVersionNum : 1,
                }}
                label={t('adminEvaluations.start_shadow.stop_playbook')}
                anchor="stop-playbook-shadow"
                reason={
                  isPositiveInt(playbookVersionText.trim())
                    ? undefined
                    : t('adminEvaluations.start_shadow.invalid')
                }
                done={t('adminEvaluations.start_shadow.stopped_playbook')}
              />
              <ActButton
                act={startPlaybook}
                input={{
                  product_type: playbookType,
                  version: Number.isFinite(pbVersionNum) && pbVersionNum > 0 ? pbVersionNum : 1,
                  live_share: Number.isFinite(shareNum) ? shareNum : 0.2,
                  cost_ceiling_micros: Number.isFinite(ceilingNum) ? ceilingNum : 5_000_000,
                  days: Number.isFinite(daysNum) ? daysNum : 7,
                }}
                label={t('adminEvaluations.start_shadow.submit_playbook')}
                kind="ink"
                anchor="submit-playbook-shadow"
                reason={pbValid ? undefined : t('adminEvaluations.start_shadow.invalid')}
                done={t('adminEvaluations.start_shadow.started')}
              />
            </>
          )}
        </Row>
      }
    >
      <Stack gap={12}>
        <Segments
          label={t('adminEvaluations.start_shadow.mode_label')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'route', label: t('adminEvaluations.start_shadow.mode_route') },
            { value: 'playbook', label: t('adminEvaluations.start_shadow.mode_playbook') },
          ]}
        />
        {mode === 'route' ? (
          <Row wrap gap={8}>
            <Field label={t('adminEvaluations.start_shadow.task')}>
              <Select
                label={t('adminEvaluations.start_shadow.task')}
                closeLabel={t('adminEvaluations.result.one_case_close')}
                value={task}
                onChange={setTask}
                options={suites.map((s) => ({ value: s.task, label: s.task }))}
              />
            </Field>
            <Field label={t('adminEvaluations.start_shadow.version')}>
              <Input value={versionText} anchor="shadow-modal-version" onChange={setVersionText} />
            </Field>
          </Row>
        ) : (
          <Row wrap gap={8}>
            <Field label={t('adminEvaluations.start_shadow.playbook_type')}>
              <Select
                label={t('adminEvaluations.start_shadow.playbook_type')}
                closeLabel={t('adminEvaluations.result.one_case_close')}
                value={playbookType}
                onChange={(v) => setPlaybookType(v as PlaybookType)}
                options={playbookTypes.map((p) => ({ value: p, label: t(playbookWords[p]) }))}
              />
            </Field>
            <Field label={t('adminEvaluations.start_shadow.playbook_version')}>
              <Input
                value={playbookVersionText}
                anchor="shadow-modal-pb-version"
                onChange={setPlaybookVersionText}
              />
            </Field>
          </Row>
        )}
        <Row wrap gap={8}>
          <Field label={t('adminEvaluations.start_shadow.share')}>
            <Input value={shareText} anchor="shadow-modal-share" onChange={setShareText} />
          </Field>
          <Field label={t('adminEvaluations.start_shadow.ceiling')}>
            <Input value={ceilingText} anchor="shadow-modal-ceiling" onChange={setCeilingText} />
          </Field>
          <Field label={t('adminEvaluations.start_shadow.days')}>
            <Input value={daysText} anchor="shadow-modal-days" onChange={setDaysText} />
          </Field>
        </Row>
      </Stack>
    </Modal>
  );
}
