/** Steps tree, flat list and model calls view for RunDetail. Chapter 18b section 2.3. */
import { observabilityWord } from '@superseo/i18n';
import { isHidden, LevelPlaceholder } from '@superseo/screens/answer';
import { useEngine, useWords } from '@superseo/screens/define';
import { Card, Chip, Empty, RunTree, Segments, Stack, Table, Text, type TreeNode } from '@superseo/ui';
import {
  flattenSteps,
  isStepError,
  type RunDetailData,
  type RunSubStep,
  stepKindWords,
  stepStateWords,
  stepVisualState,
} from './shared.ts';

type ViewMode = 'tree' | 'flat' | 'model_calls';

export function StepsCard({
  run,
  view,
  onViewChange,
  selectedSeq,
  onSelectSeq,
}: {
  run: RunDetailData;
  view: ViewMode;
  onViewChange: (next: ViewMode) => void;
  selectedSeq: number | null;
  onSelectSeq: (seq: number) => void;
}) {
  const { t, format, locale } = useWords();
  const { words } = useEngine();

  const startMs = new Date(run.started_at ?? run.created_at).getTime();
  const totalMs = Math.max(run.active_ms, 1);

  const rangeOf = (step: RunSubStep): { from?: number; to?: number } => {
    if (step.kind === 'wait') return { from: 0, to: 1 };
    const s = new Date(step.started_at).getTime();
    const dur = step.duration_ms ?? 0;
    const from = Math.max(0, Math.min(1, (s - startMs) / totalMs));
    const to = Math.max(from, Math.min(1, (s + dur - startMs) / totalMs));
    return { from, to };
  };

  const toNode = (step: RunSubStep, children?: readonly RunSubStep[]): TreeNode => {
    const label = step.operation ?? step.task ?? step.name;
    const parts: string[] = [t(stepKindWords[step.kind])];
    if (step.provider !== null) {
      parts.push(step.tier !== null ? `${step.provider} · ${step.tier}` : step.provider);
    }
    if (typeof step.summary === 'string' && step.summary.length > 0) parts.push(step.summary);
    else if (isHidden(step.summary)) {
      parts.push(words('refused.hidden', { level: observabilityWord(locale, step.summary.level_needed) }));
    }
    if (step.possible_injection) parts.push(t('runDetail.steps.injection'));
    const tookParts: string[] = [];
    if (step.duration_ms !== null) tookParts.push(format.duration(step.duration_ms, 'short'));
    if (step.cost_micros > 0) tookParts.push(format.money(step.cost_micros));
    const timing = rangeOf(step);

    const hasError = isStepError(step);
    const stateLabel =
      hasError && step.state === 'done'
        ? t(
            typeof step.summary === 'string' && step.summary.startsWith('Refused:')
              ? 'runDetail.step_state.refused'
              : 'runDetail.step_state.failed',
          )
        : t(stepStateWords[step.state]);

    return {
      key: String(step.seq),
      label: `${String(step.seq).padStart(2, '0')} ${label}`,
      detail: `— ${parts.join(' · ')}`,
      state: stepVisualState(step),
      stateLabel,
      ...(tookParts.length > 0 ? { took: tookParts.join(' · ') } : {}),
      ...timing,
      anchor: `step-${step.seq}`,
      ...(children !== undefined && children.length > 0
        ? { children: children.map((child) => toNode(child)) }
        : {}),
    };
  };

  const flat = flattenSteps(run.steps);
  const shownRows = view === 'model_calls' ? flat.filter((step) => step.kind === 'model_call') : flat;
  const selectedRow = selectedSeq === null ? undefined : shownRows.find((row) => row.seq === selectedSeq);
  const selectedTableKey =
    selectedRow === undefined ? undefined : `${selectedRow.seq}-${selectedRow.attempt}`;

  return (
    <Card
      level={2}
      title={t('runDetail.steps.title')}
      body={run.steps.length === 0 ? 'normal' : 'flush'}
      actions={
        <Segments<ViewMode>
          label={t('runDetail.steps.view')}
          value={view}
          onChange={onViewChange}
          options={[
            { value: 'tree', label: t('runDetail.steps.view.tree') },
            { value: 'flat', label: t('runDetail.steps.view.flat') },
            { value: 'model_calls', label: t('runDetail.steps.view.model_calls') },
          ]}
          anchor="steps-view"
        />
      }
      footer={t('runDetail.steps.footer')}
      anchor="steps-card"
    >
      {run.steps.length === 0 ? (
        <Empty>{t('runDetail.steps.empty')}</Empty>
      ) : view === 'tree' ? (
        <RunTree
          label={t('runDetail.steps.title')}
          nodes={run.steps.map((step) => toNode(step, step.steps))}
          selected={selectedSeq === null ? undefined : String(selectedSeq)}
          onOpen={(key) => {
            const parsed = Number.parseInt(key, 10);
            if (Number.isInteger(parsed)) onSelectSeq(parsed);
          }}
        />
      ) : (
        <Table<RunSubStep>
          label={t('runDetail.steps.title')}
          rows={shownRows}
          keyOf={(row) => `${row.seq}-${row.attempt}`}
          anchorOf={(row) => `step-${row.seq}`}
          selected={selectedTableKey}
          onOpen={(row) => onSelectSeq(row.seq)}
          dense
          minWidth={760}
          columns={[
            {
              key: 'seq',
              head: t('runDetail.steps.col.seq'),
              share: 0.4,
              numeric: true,
              cell: (row) => String(row.seq).padStart(2, '0'),
            },
            {
              key: 'kind',
              head: t('runDetail.steps.col.kind'),
              share: 0.9,
              cell: (row) => t(stepKindWords[row.kind]),
            },
            {
              key: 'step',
              head: t('runDetail.steps.col.step'),
              share: 2.2,
              text: (row) => row.operation ?? row.task ?? row.name,
              cell: (row) => (
                <Stack gap={4}>
                  <Text size="small" face="mono">
                    {row.operation ?? row.task ?? row.name}
                  </Text>
                  {typeof row.summary === 'string' ? (
                    <Text size="small" tone="dim">
                      {row.summary}
                    </Text>
                  ) : isHidden(row.summary) ? (
                    <LevelPlaceholder hidden={row.summary} />
                  ) : null}
                  {row.possible_injection ? (
                    <Text size="small" tone="foul">
                      {t('runDetail.steps.injection')}
                    </Text>
                  ) : null}
                </Stack>
              ),
            },
            {
              key: 'provider',
              head: t('runDetail.steps.col.provider'),
              share: 1.2,
              cell: (row) =>
                row.provider === null
                  ? '–'
                  : row.tier !== null
                    ? `${row.provider} · ${row.tier}`
                    : row.provider,
            },
            {
              key: 'duration',
              head: t('runDetail.steps.col.duration'),
              share: 0.7,
              numeric: true,
              cell: (row) => (row.duration_ms === null ? '–' : format.duration(row.duration_ms, 'short')),
            },
            {
              key: 'cost',
              head: t('runDetail.steps.col.cost'),
              share: 0.7,
              numeric: true,
              cell: (row) => (row.cost_micros > 0 ? format.money(row.cost_micros) : '–'),
            },
            {
              key: 'state',
              head: t('runDetail.steps.col.state'),
              share: 0.9,
              text: (row) =>
                isStepError(row) && row.state === 'done'
                  ? t(
                      typeof row.summary === 'string' && row.summary.startsWith('Refused:')
                        ? 'runDetail.step_state.refused'
                        : 'runDetail.step_state.failed',
                    )
                  : t(stepStateWords[row.state]),
              cell: (row) => (
                <Chip state={stepVisualState(row)}>
                  {isStepError(row) && row.state === 'done'
                    ? t(
                        typeof row.summary === 'string' && row.summary.startsWith('Refused:')
                          ? 'runDetail.step_state.refused'
                          : 'runDetail.step_state.failed',
                      )
                    : t(stepStateWords[row.state])}
                </Chip>
              ),
            },
          ]}
        />
      )}
    </Card>
  );
}
