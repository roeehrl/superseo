/** Comparison result card (`evaluation.run_get`). Chapter 18b section 5.10. */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Outside, type OutsideText } from '@superseo/screens/records';
import { Button, Card, Chip, type Column, Modal, Note, Row, Stack, Table, Text } from '@superseo/ui';
import { useState } from 'react';
import { compareResultWords, type EvalRunDetail, runChipOf } from './evals.ts';

const { useRead } = screenHooks('AdminEvaluations');

function OneCaseModal({
  caseKey,
  candText,
  baseText,
  onClose,
}: {
  caseKey: string;
  candText: OutsideText | null;
  baseText: OutsideText | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);

  return (
    <Modal
      open
      title={t('adminEvaluations.result.one_case_title', { key: caseKey })}
      closeLabel={t('adminEvaluations.result.one_case_close')}
      onClose={onClose}
      anchor="one-case-modal"
      footer={<Button label={t('adminEvaluations.result.one_case_close')} onPress={onClose} />}
    >
      <Stack gap={12}>
        <Stack gap={4}>
          <Text size="small" weight={600}>
            {t('adminEvaluations.result.col_cand')}
          </Text>
          {candText === null ? (
            <Text size="small" tone="faint">
              {t('adminEvaluations.result.no_answer')}
            </Text>
          ) : (
            <Outside text={candText} anchor="one-case-candidate-answer" />
          )}
        </Stack>
        <Stack gap={4}>
          <Text size="small" weight={600}>
            {t('adminEvaluations.result.col_base')}
          </Text>
          {baseText === null ? (
            <Text size="small" tone="faint">
              {t('adminEvaluations.result.no_answer')}
            </Text>
          ) : (
            <Outside text={baseText} anchor="one-case-baseline-answer" />
          )}
        </Stack>
      </Stack>
    </Modal>
  );
}

function ResultBody({
  data,
  outside,
  onInspectCase,
}: {
  data: EvalRunDetail;
  outside: readonly OutsideText[];
  onInspectCase: (key: string | null) => void;
}) {
  const { t, format } = useWords();

  const sameColumns: readonly Column<EvalRunDetail['on_same_cases'][number]>[] = [
    {
      key: 'candidate',
      head: t('adminEvaluations.result.col_candidate'),
      cell: (row) => (
        <Row wrap gap={6}>
          <Text face="mono" size="small">
            {`${row.candidate.provider} · ${row.candidate.model}`}
          </Text>
          {row.is_live ? <Chip state="fair">{t('adminEvaluations.result.live_badge')}</Chip> : null}
        </Row>
      ),
    },
    {
      key: 'score',
      head: t('adminEvaluations.result.col_score'),
      numeric: true,
      cell: (row) => (
        <Text face="mono" size="small">
          {row.numbers.score === null
            ? t('adminEvaluations.shadow.no_value')
            : format.percent(row.numbers.score)}
        </Text>
      ),
    },
    {
      key: 'cost',
      head: t('adminEvaluations.result.col_case_cost'),
      numeric: true,
      cell: (row) => (
        <Text face="mono" size="small">
          {row.numbers.cost_per_case_micros === null
            ? t('adminEvaluations.shadow.no_value')
            : format.money(row.numbers.cost_per_case_micros)}
        </Text>
      ),
    },
    {
      key: 'median',
      head: t('adminEvaluations.result.col_median'),
      numeric: true,
      cell: (row) => (
        <Text face="mono" size="small">
          {row.numbers.median_ms === null
            ? t('adminEvaluations.shadow.no_value')
            : `${format.number(row.numbers.median_ms)} ms`}
        </Text>
      ),
    },
    {
      key: 'wlt',
      head: t('adminEvaluations.result.col_wlt'),
      numeric: true,
      cell: (row) => (
        <Text face="mono" size="small">
          {`${row.wins} / ${row.ties} / ${row.losses}`}
        </Text>
      ),
    },
  ];

  const caseColumns: readonly Column<EvalRunDetail['results'][number]>[] = [
    {
      key: 'key',
      head: t('adminEvaluations.result.col_case'),
      cell: (row) => (
        <Text face="mono" size="small">
          {row.key}
        </Text>
      ),
    },
    {
      key: 'cand',
      head: t('adminEvaluations.result.col_cand'),
      cell: (row) => (
        <Chip state={row.candidate.passed ? 'fair' : 'foul'}>
          {row.candidate.passed ? t('adminEvaluations.result.passed') : t('adminEvaluations.result.failed')}
        </Chip>
      ),
    },
    {
      key: 'base',
      head: t('adminEvaluations.result.col_base'),
      cell: (row) =>
        row.baseline === null ? (
          <Text size="small" tone="faint">
            {t('adminEvaluations.shadow.no_value')}
          </Text>
        ) : (
          <Chip state={row.baseline.passed ? 'fair' : 'foul'}>
            {row.baseline.passed ? t('adminEvaluations.result.passed') : t('adminEvaluations.result.failed')}
          </Chip>
        ),
    },
    {
      key: 'cmp',
      head: t('adminEvaluations.result.col_cmp'),
      cell: (row) =>
        row.compared === null ? (
          <Text size="small" tone="faint">
            {t('adminEvaluations.shadow.no_value')}
          </Text>
        ) : (
          <Text size="small">{t(compareResultWords[row.compared])}</Text>
        ),
    },
    {
      key: 'inspect',
      head: t('adminEvaluations.result.col_inspect'),
      quiet: true,
      cell: (row) => (
        <Button
          size="small"
          kind="ghost"
          label={t('adminEvaluations.result.inspect_one', { key: row.key })}
          onPress={() => onInspectCase(row.key)}
        />
      ),
    },
  ];

  const oneCase = data.one_case;
  const candText =
    oneCase?.candidate === null || oneCase?.candidate === undefined
      ? null
      : (outside.find((o) => o.from === oneCase.candidate?.stands_in) ?? null);
  const baseText =
    oneCase?.baseline === null || oneCase?.baseline === undefined
      ? null
      : (outside.find((o) => o.from === oneCase.baseline?.stands_in) ?? null);

  return (
    <Card
      level={2}
      title={t('adminEvaluations.result.title', { task: data.task })}
      anchor="result"
      actions={
        <Row wrap gap={8}>
          {(() => {
            const chip = runChipOf(data.state, data.passed);
            return <Chip state={chip.state}>{t(chip.word)}</Chip>;
          })()}
          {data.gate.is_open && data.gate.holds_until !== null ? (
            <Chip state="fair">
              {t('adminEvaluations.result.gate_open', { until: format.dateTime(data.gate.holds_until) })}
            </Chip>
          ) : (
            <Chip state="watch">{t('adminEvaluations.result.gate_closed')}</Chip>
          )}
        </Row>
      }
    >
      <Stack gap={16}>
        <Row wrap gap={16}>
          <Text face="mono" size="small">
            {t('adminEvaluations.result.wlt', {
              wins: data.wins,
              ties: data.ties,
              losses: data.losses,
            })}
          </Text>
          {data.must_pass_failures > 0 ? (
            <Text size="small" tone="foul">
              {t('adminEvaluations.result.must_pass_fail', { count: data.must_pass_failures })}
            </Text>
          ) : null}
          <Text face="mono" size="small" tone="dim">
            {t('adminEvaluations.result.cost_time', {
              cost: format.money(data.cost_micros),
              ms:
                data.duration_ms === null
                  ? t('adminEvaluations.shadow.no_value')
                  : format.number(data.duration_ms),
            })}
          </Text>
        </Row>

        {data.fell_short.length === 0 ? null : (
          <Note state="foul" title={t('adminEvaluations.result.fell_short')}>
            {data.fell_short.join(' · ')}
          </Note>
        )}

        {data.on_same_cases.length === 0 ? null : (
          <Stack gap={8}>
            <Text size="small" weight={600}>
              {t('adminEvaluations.result.same_cases_title')}
            </Text>
            <Table
              label={t('adminEvaluations.result.same_cases_title')}
              columns={sameColumns}
              rows={data.on_same_cases}
              keyOf={(r) => r.eval_run_id}
            />
          </Stack>
        )}

        {data.results.length === 0 ? null : (
          <Stack gap={8}>
            <Text size="small" weight={600}>
              {t('adminEvaluations.result.cases_title')}
            </Text>
            <Table
              label={t('adminEvaluations.result.cases_title')}
              columns={caseColumns}
              rows={data.results}
              keyOf={(r) => r.key}
            />
          </Stack>
        )}
      </Stack>

      {oneCase === null ? null : (
        <OneCaseModal
          caseKey={oneCase.key}
          candText={candText}
          baseText={baseText}
          onClose={() => onInspectCase(null)}
        />
      )}
    </Card>
  );
}

export function ComparisonResultCard({ runId }: { runId: string | null }) {
  const [inspectCase, setInspectCase] = useState<string | null>(null);
  const read = useRead(
    'evaluation.run_get',
    runId === null
      ? null
      : {
          eval_run_id: runId,
          ...(inspectCase === null ? {} : { case: inspectCase }),
        },
    { events: [] },
  );

  if (runId === null) return null;

  return (
    <Reading read={read}>
      {(data) => <ResultBody data={data} outside={read.outside} onInspectCase={setInspectCase} />}
    </Reading>
  );
}
