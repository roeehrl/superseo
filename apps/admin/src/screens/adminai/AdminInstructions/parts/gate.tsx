/** Evaluation gate card, promote action and run comparison for AdminInstructions. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { useRole } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import {
  Card,
  Chip,
  Col,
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
}: {
  kind: 'layer' | 'playbook';
  locked: boolean;
  layerKey?: InstructionVersion['layer'];
  productType?: PlaybookVersion['product_type'];
  version: number;
  state: string;
  gate: InstructionVersion['gate'] | PlaybookVersion['gate'];
}) {
  const { t, format } = useWords();
  const role = useRole();
  const go = useGo();
  const [overrideReason, setOverrideReason] = useState('');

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
        <Chip state={gate.is_met ? 'fair' : 'foul'}>
          {gate.is_met ? t('adminInstructions.gate.met') : t('adminInstructions.gate.unmet')}
        </Chip>
      }
    >
      <Stack gap={12}>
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
              termWidth={112}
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
                  term: t('adminInstructions.gate.suites_title'),
                  value: t('adminInstructions.case.must_pass_fail', {
                    count: comparison.must_pass_failures,
                  }),
                },
                {
                  key: 'cost',
                  term: t('adminInstructions.case.cost', { cost: format.money(comparison.cost_micros) }),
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

export function EvaluationRunCard({ evalRunId }: { evalRunId: string | null }) {
  const { t } = useWords();
  const go = useGo();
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
      actions={
        run.data == null ? undefined : (
          <Link href={go.to('AdminEvaluations', { task: run.data.task, run: run.data.id })}>
            {t('adminInstructions.case.read_in_evals')}
          </Link>
        )
      }
    >
      <Reading read={run}>
        {(data: EvalRunDetail) => (
          <Table
            label={t('adminInstructions.case.title')}
            rows={data.results.slice(0, 12)}
            keyOf={(row) => row.key}
            minWidth={480}
            empty={<Text tone="faint">{t('adminInstructions.case.empty')}</Text>}
            columns={[
              {
                key: 'key',
                head: t('adminInstructions.case.key'),
                share: 2,
                cell: (row) => (
                  <Row wrap gap={6}>
                    <Text size="small" weight={600}>
                      {row.key}
                    </Text>
                    {row.is_brought ? <Tag look="shallows">{t('adminInstructions.case.brought')}</Tag> : null}
                  </Row>
                ),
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
                text: (row) => row.compared ?? '',
              },
            ]}
          />
        )}
      </Reading>
    </Card>
  );
}
