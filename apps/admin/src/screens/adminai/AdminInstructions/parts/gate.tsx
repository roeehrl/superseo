/** Evaluation gate card, promote action and run comparison for AdminInstructions. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { useRole } from '@superseo/screens/data';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Button,
  Card,
  Chip,
  Col,
  Cols,
  Empty,
  Facts,
  Field,
  Input,
  Link,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { Sounding } from '@superseo/ui/charts';
import { useState } from 'react';
import type { EvalRunDetail, InstructionVersion, PlaybookVersion } from './types.ts';

const { useRead, useAct, useGo } = screenHooks('AdminInstructions');

export function GateCard({
  kind,
  locked,
  layerKey,
  productType,
  version,
  state,
  gate,
  override,
  overrideReason: appliedOverrideReason,
}: {
  kind: 'layer' | 'playbook';
  locked: boolean;
  layerKey?: InstructionVersion['layer'];
  productType?: PlaybookVersion['product_type'];
  version: number;
  state: string;
  gate: InstructionVersion['gate'] | PlaybookVersion['gate'];
  override?: PlaybookVersion['override'] | undefined;
  overrideReason?: string | null | undefined;
}) {
  const { t, format } = useWords();
  const role = useRole();
  const go = useGo();
  const [overrideReason, setOverrideReason] = useState('');

  useHold('dirty', overrideReason.trim().length > 0);

  const promoteLayer = useAct('instruction.promote', {
    refresh: ['instruction.list', 'instruction.get', 'playbook.list'],
  });
  const promotePlaybook = useAct('playbook.promote', {
    refresh: ['playbook.list', 'playbook.get'],
  });

  const isOwner = role === 'owner';
  const isLive = state === 'live' || state === 'current';
  const isRetired = state === 'retired' || state === 'superseded';
  const canOverride = isOwner && !gate.is_met && gate.can_be_overridden;
  const hasOverride = canOverride && overrideReason.trim().length >= 3;
  const comparison = gate.comparison;

  const suites = 'suites' in gate ? gate.suites : null;
  const lacksShadow = 'lacks_shadow_run' in gate ? gate.lacks_shadow_run : false;

  const disabledReason = isLive
    ? t('adminInstructions.gate.promote_already_live')
    : isRetired
      ? t('adminInstructions.gate.promote_retired')
      : !gate.is_met && !hasOverride
        ? (gate.why ??
          (gate.can_be_overridden
            ? t('adminInstructions.gate.promote_blocked_no_override')
            : t('adminInstructions.gate.override_not_allowed')))
        : undefined;

  const promoteLabel =
    kind === 'playbook'
      ? t('adminInstructions.gate.promote_playbook', { version })
      : t('adminInstructions.gate.promote_layer', { version });

  return (
    <Card
      title={t('adminInstructions.gate.title')}
      level={3}
      anchor="gate"
      actions={
        <Row wrap gap={6}>
          {override?.is_not_evaluated ? (
            <Chip state="watch" anchor="gate-not-evaluated">
              {t('adminInstructions.gate.not_evaluated')}
            </Chip>
          ) : null}
          <Chip state={gate.is_met ? 'fair' : 'foul'}>
            {gate.is_met ? t('adminInstructions.gate.met') : t('adminInstructions.gate.unmet')}
          </Chip>
        </Row>
      }
    >
      <Stack gap={12}>
        {override !== null && override !== undefined ? (
          <Note
            state={override.is_not_evaluated ? 'watch' : 'plain'}
            title={t('adminInstructions.gate.override_applied')}
            anchor="gate-override-note"
          >
            <Stack gap={4}>
              <Text size="small">{override.reason}</Text>
              {override.is_not_evaluated ? (
                <Text size="small" tone="dim">
                  {t('adminInstructions.gate.not_evaluated_note')}
                </Text>
              ) : null}
            </Stack>
          </Note>
        ) : appliedOverrideReason ? (
          <Note
            state="watch"
            title={t('adminInstructions.gate.override_applied')}
            anchor="gate-override-note"
          >
            <Text size="small">{appliedOverrideReason}</Text>
          </Note>
        ) : null}

        {!gate.is_met && gate.why !== null ? <Note state="foul" title={gate.why} anchor="gate-why" /> : null}

        {comparison === null ? (
          <Text size="small" tone="dim">
            {t('adminInstructions.case.empty')}
          </Text>
        ) : (
          <Stack gap={12}>
            <Row justify="spread" wrap gap={8}>
              <Text size="small" weight={600}>
                {comparison.task}
              </Text>
              <Link
                href={go.to('AdminEvaluations', {
                  task: comparison.task,
                  run: comparison.id,
                })}
              >
                {t('adminInstructions.case.read_in_evals')}
              </Link>
            </Row>

            {comparison.baseline_score === null ? null : (
              <Col gap={4}>
                <Text size="small" tone="faint">
                  {t('adminInstructions.case.baseline')}
                </Text>
                <Sounding
                  value={comparison.baseline_score}
                  most={1}
                  tone="quiet"
                  says={format.percent(comparison.baseline_score)}
                  label={`${t('adminInstructions.case.baseline')}: ${format.percent(comparison.baseline_score)}`}
                />
              </Col>
            )}
            {comparison.score === null ? null : (
              <Col gap={4}>
                <Text size="small" tone="faint">
                  {t('adminInstructions.case.candidate')}
                </Text>
                <Sounding
                  value={comparison.score}
                  most={1}
                  tone="ours"
                  says={format.percent(comparison.score)}
                  label={`${t('adminInstructions.case.candidate')}: ${format.percent(comparison.score)}`}
                />
              </Col>
            )}

            <Facts
              termWidth={132}
              items={[
                {
                  key: 'wins',
                  term: t('adminInstructions.case.score'),
                  value: t('adminInstructions.case.wins_losses', {
                    wins: comparison.wins,
                    ties: comparison.ties,
                    losses: comparison.losses,
                  }),
                },
                {
                  key: 'must',
                  term: t('adminInstructions.case.must_pass_label'),
                  value: t('adminInstructions.case.must_pass_fail', {
                    count: comparison.must_pass_failures,
                  }),
                },
                {
                  key: 'cost',
                  term: t('adminInstructions.case.cost_label'),
                  value: format.money(comparison.cost_micros),
                },
              ]}
            />
          </Stack>
        )}

        {gate.holds_until === null ? null : (
          <Text size="small" tone="dim">
            {t('adminInstructions.gate.holds_until', { at: format.dateTime(gate.holds_until) })}
          </Text>
        )}

        {lacksShadow ? <Note state="watch" title={t('adminInstructions.gate.lacks_shadow')} /> : null}

        {suites === null || suites.length === 0 ? null : (
          <Col gap={4}>
            <Text size="small" weight={600}>
              {t('adminInstructions.gate.suites_title')}
            </Text>
            <List label={t('adminInstructions.gate.suites_title')}>
              {suites.map((suite, index) => (
                <ListRow
                  key={suite.task}
                  title={suite.task}
                  last={index === suites.length - 1}
                  meta={
                    <Col gap={4}>
                      {suite.why === null ? null : (
                        <Text size="small" tone="dim">
                          {suite.why}
                        </Text>
                      )}
                      <Row wrap gap={6}>
                        <Chip state={suite.is_met ? 'fair' : 'foul'}>
                          {suite.is_met
                            ? t('adminInstructions.gate.suite_met')
                            : t('adminInstructions.gate.suite_unmet')}
                        </Chip>
                        {suite.is_won ? (
                          <Tag look="shallows">{t('adminInstructions.gate.suite_won')}</Tag>
                        ) : null}
                      </Row>
                    </Col>
                  }
                />
              ))}
            </List>
          </Col>
        )}

        {!gate.is_met && !gate.can_be_overridden ? (
          <Note state="foul" title={t('adminInstructions.gate.override_not_allowed')} />
        ) : null}

        {canOverride && !isLive && !isRetired ? (
          <Field
            label={t('adminInstructions.gate.override_title')}
            hint={t('adminInstructions.gate.override_hint')}
          >
            <Input value={overrideReason} onChange={setOverrideReason} anchor="override-reason" />
          </Field>
        ) : null}

        {kind === 'layer' && layerKey !== undefined ? (
          <ActButton
            act={promoteLayer}
            input={{
              layer: layerKey,
              version,
              ...(comparison === null ? {} : { eval_run_id: comparison.id }),
              ...(hasOverride ? { override_reason: overrideReason.trim() } : {}),
            }}
            label={promoteLabel}
            kind="primary"
            anchor="promote-version"
            disabled={locked && !isOwner}
            reason={locked && !isOwner ? t('adminInstructions.assembly.locked_badge') : disabledReason}
            done={t('adminInstructions.gate.promoted_layer', { version })}
          />
        ) : null}

        {kind === 'playbook' && productType !== undefined ? (
          <ActButton
            act={promotePlaybook}
            input={{
              product_type: productType,
              version,
              ...(comparison === null ? {} : { eval_run_id: comparison.id }),
              ...(hasOverride ? { override_reason: overrideReason.trim() } : {}),
            }}
            label={promoteLabel}
            kind="primary"
            anchor="promote-version"
            reason={disabledReason}
            done={t('adminInstructions.gate.promoted_playbook', { version })}
          />
        ) : null}
      </Stack>
    </Card>
  );
}

const defaultShownResults = 12;

export function EvaluationRunCard({ evalRunId }: { evalRunId: string | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const [showAll, setShowAll] = useState(false);

  const run = useRead('evaluation.run_get', evalRunId === null ? null : { eval_run_id: evalRunId }, {
    events: [],
  });

  if (evalRunId === null) {
    return (
      <Card title={t('adminInstructions.case.title')} level={3}>
        <Empty icon="flask">{t('adminInstructions.case.empty')}</Empty>
      </Card>
    );
  }

  return (
    <Card
      title={t('adminInstructions.case.title')}
      level={3}
      anchor="evaluation-run-card"
      actions={
        run.data == null ? undefined : (
          <Link href={go.to('AdminEvaluations', { task: run.data.task, run: run.data.id })}>
            {t('adminInstructions.case.read_in_evals')}
          </Link>
        )
      }
    >
      <Reading read={run}>
        {(data: EvalRunDetail) => {
          const outside = run.state === 'ready' ? run.outside : [];
          const hasMore = data.results.length > defaultShownResults;
          const shownRows = showAll ? data.results : data.results.slice(0, defaultShownResults);
          const baselineBlock =
            data.one_case?.baseline == null
              ? undefined
              : outside.find((o) => o.from === data.one_case?.baseline?.stands_in);
          const candidateBlock =
            data.one_case?.candidate == null
              ? undefined
              : outside.find((o) => o.from === data.one_case?.candidate?.stands_in);

          return (
            <Stack gap={16}>
              {data.one_case === null ? null : (
                <Card
                  title={`${t('adminInstructions.case.one_case_title')} · ${data.one_case.key}`}
                  level={4}
                  anchor="one-case-comparison"
                >
                  <Cols min={240} gap={12}>
                    <Col gap={4}>
                      <Text size="small" weight={600}>
                        {t('adminInstructions.case.baseline')}
                      </Text>
                      {baselineBlock !== undefined ? (
                        <Outside text={baselineBlock} short />
                      ) : data.one_case.baseline !== null ? (
                        <Text size="small" tone="dim">
                          {t('adminInstructions.case.one_case_chars', {
                            count: data.one_case.baseline.characters,
                          })}
                        </Text>
                      ) : (
                        <Text size="small" tone="faint">
                          {t('adminInstructions.case.one_case_no_answer')}
                        </Text>
                      )}
                    </Col>
                    <Col gap={4}>
                      <Text size="small" weight={600}>
                        {t('adminInstructions.case.candidate')}
                      </Text>
                      {candidateBlock !== undefined ? (
                        <Outside text={candidateBlock} short />
                      ) : data.one_case.candidate !== null ? (
                        <Text size="small" tone="dim">
                          {t('adminInstructions.case.one_case_chars', {
                            count: data.one_case.candidate.characters,
                          })}
                        </Text>
                      ) : (
                        <Text size="small" tone="faint">
                          {t('adminInstructions.case.one_case_no_answer')}
                        </Text>
                      )}
                    </Col>
                  </Cols>
                </Card>
              )}

              <Table
                label={t('adminInstructions.case.title')}
                rows={shownRows}
                keyOf={(row) => row.key}
                minWidth={560}
                empty={<Text tone="faint">{t('adminInstructions.case.empty')}</Text>}
                columns={[
                  {
                    key: 'key',
                    head: t('adminInstructions.case.key'),
                    share: 2.2,
                    cell: (row) => {
                      const candNotes = row.candidate.tries.flatMap((tr) => tr.notes);
                      const baseNotes = row.baseline?.tries.flatMap((tr) => tr.notes) ?? [];
                      return (
                        <Col gap={4}>
                          <Row wrap gap={6}>
                            <Text size="small" weight={600}>
                              {row.key}
                            </Text>
                            {row.is_must_pass ? (
                              <Tag look="land">{t('adminInstructions.case.must_pass_tag')}</Tag>
                            ) : null}
                            {row.is_brought ? (
                              <Tag look="shallows">{t('adminInstructions.case.brought')}</Tag>
                            ) : null}
                          </Row>
                          {candNotes.length === 0 && baseNotes.length === 0 ? null : (
                            <Text size="small" tone="faint">
                              {[...candNotes, ...baseNotes].slice(0, 2).join(' · ')}
                            </Text>
                          )}
                        </Col>
                      );
                    },
                    text: (row) => row.key,
                  },
                  {
                    key: 'baseline',
                    head: t('adminInstructions.case.baseline'),
                    share: 1,
                    cell: (row) =>
                      row.baseline === null
                        ? '—'
                        : row.baseline.passed
                          ? t('adminInstructions.case.passed')
                          : t('adminInstructions.case.failed'),
                  },
                  {
                    key: 'candidate',
                    head: t('adminInstructions.case.candidate'),
                    share: 1,
                    cell: (row) =>
                      row.candidate.passed
                        ? t('adminInstructions.case.passed')
                        : t('adminInstructions.case.failed'),
                  },
                  {
                    key: 'compared',
                    head: t('adminInstructions.case.result'),
                    share: 1,
                    cell: (row) =>
                      row.compared === 'win' ? (
                        <Chip state="fair">{t('adminInstructions.case.compared_win')}</Chip>
                      ) : row.compared === 'loss' ? (
                        <Chip state="foul">{t('adminInstructions.case.compared_loss')}</Chip>
                      ) : row.compared === 'tie' ? (
                        <Chip>{t('adminInstructions.case.compared_tie')}</Chip>
                      ) : (
                        '—'
                      ),
                    text: (row) =>
                      row.compared === 'win'
                        ? t('adminInstructions.case.compared_win')
                        : row.compared === 'loss'
                          ? t('adminInstructions.case.compared_loss')
                          : row.compared === 'tie'
                            ? t('adminInstructions.case.compared_tie')
                            : '',
                  },
                ]}
              />

              {hasMore ? (
                <Row wrap gap={12} align="center">
                  <Text size="small" tone="dim">
                    {t('adminInstructions.case.showing_subset', {
                      shown: shownRows.length,
                      total: data.results.length,
                    })}
                  </Text>
                  <Button
                    label={
                      showAll
                        ? t('adminInstructions.case.show_fewer', { shown: defaultShownResults })
                        : t('adminInstructions.case.show_all', { total: data.results.length })
                    }
                    size="small"
                    kind="ghost"
                    anchor="eval-results-toggle"
                    onPress={() => setShowAll(!showAll)}
                  />
                  <Link href={go.to('AdminEvaluations', { task: data.task, run: data.id })}>
                    {t('adminInstructions.case.read_in_evals')}
                  </Link>
                </Row>
              ) : null}

              {data.on_same_cases.length === 0 ? null : (
                <Stack gap={8}>
                  <Text size="small" weight={600}>
                    {t('adminInstructions.case.same_cases_title')}
                  </Text>
                  <Table
                    label={t('adminInstructions.case.same_cases_title')}
                    rows={data.on_same_cases}
                    keyOf={(row) => row.eval_run_id}
                    minWidth={480}
                    columns={[
                      {
                        key: 'candidate',
                        head: t('adminInstructions.case.same_cases_candidate'),
                        share: 2,
                        cell: (row) => (
                          <Row wrap gap={6}>
                            <Text size="small">{row.candidate.model}</Text>
                            {row.is_live ? (
                              <Chip state="fair">{t('adminInstructions.case.same_cases_live')}</Chip>
                            ) : null}
                          </Row>
                        ),
                      },
                      {
                        key: 'score',
                        head: t('adminInstructions.case.same_cases_score'),
                        share: 1,
                        numeric: true,
                        cell: (row) => (row.numbers.score === null ? '—' : format.percent(row.numbers.score)),
                      },
                      {
                        key: 'must',
                        head: t('adminInstructions.case.must_pass_label'),
                        share: 1,
                        numeric: true,
                        cell: (row) => format.number(row.must_pass_failures),
                      },
                      {
                        key: 'cost',
                        head: t('adminInstructions.case.same_cases_cost'),
                        share: 1,
                        numeric: true,
                        cell: (row) =>
                          row.numbers.cost_per_case_micros === null
                            ? '—'
                            : format.money(row.numbers.cost_per_case_micros),
                      },
                    ]}
                  />
                </Stack>
              )}
            </Stack>
          );
        }}
      </Reading>
    </Card>
  );
}
