/** Suites table, suite detail (cases, rubrics, bars), case editor modal, and run-suite modal. Chapter 18b section 5.10. */
import { modelTaskSchema } from '@superseo/api-contract/manifest/model-tasks';
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  type Column,
  Empty,
  Field,
  Input,
  Modal,
  Note,
  Row,
  Segments,
  Select,
  Stack,
  Table,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import {
  type CaseOrigin,
  caseOrigins,
  type EvalSuite,
  type GraderKind,
  graderWords,
  originWords,
  type PlaybookType,
  playbookTypes,
  playbookWords,
  refreshEvals,
  runStateWords,
  type SuiteCase,
  type SuiteEntry,
} from './evals.ts';

const { useRead, useAct, useParams } = screenHooks('AdminEvaluations');

export function SuitesCard({
  suites,
  show,
  selectedTask,
  onShowChange,
  onSelectSuite,
}: {
  suites: readonly SuiteEntry[];
  show: 'most_used' | 'all';
  selectedTask: string | null;
  onShowChange: (next: 'most_used' | 'all') => void;
  onSelectSuite: (entry: SuiteEntry) => void;
}) {
  const { t, format } = useWords();

  const columns: readonly Column<SuiteEntry>[] = [
    {
      key: 'suite',
      head: t('adminEvaluations.suites.col_suite'),
      cell: (entry) => (
        <Stack gap={2}>
          <Text face="mono" weight={600}>
            {entry.task}
          </Text>
          <Text size="tiny" tone="dim">
            {entry.measures}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'cases',
      head: t('adminEvaluations.suites.col_cases'),
      numeric: true,
      cell: (entry) => (
        <Text face="mono" size="small">
          {format.number(entry.cases.length)}
        </Text>
      ),
    },
    {
      key: 'live',
      head: t('adminEvaluations.suites.col_live'),
      numeric: true,
      cell: (entry) => (
        <Text face="mono" size="small">
          {entry.live.score === null
            ? t('adminEvaluations.suites.never_run')
            : format.percent(entry.live.score)}
        </Text>
      ),
    },
    {
      key: 'bar',
      head: t('adminEvaluations.suites.col_bar'),
      numeric: true,
      cell: (entry) => (
        <Text face="mono" size="small">
          {t('adminEvaluations.suites.bar_pair', {
            pass: Math.round(entry.bars.pass_bar * 100),
            drop: Math.round(entry.bars.max_drop * 100),
          })}
        </Text>
      ),
    },
    {
      key: 'last',
      head: t('adminEvaluations.suites.col_last'),
      cell: (entry) =>
        entry.last_run === null ? (
          <Chip state={entry.live.is_starting_guess ? 'watch' : 'plain'}>
            {entry.live.is_starting_guess
              ? t('adminEvaluations.suites.starting_guess')
              : t('adminEvaluations.suites.never_run')}
          </Chip>
        ) : (
          <Stack gap={2}>
            <Chip
              state={
                entry.last_run.state === 'failed'
                  ? 'foul'
                  : entry.last_run.passed
                    ? 'fair'
                    : entry.last_run.state === 'running'
                      ? 'sea'
                      : 'watch'
              }
            >
              {t(runStateWords[entry.last_run.state])}
            </Chip>
            <Text size="tiny" tone="faint">
              {format.dateTime(entry.last_run.started_at)}
            </Text>
          </Stack>
        ),
    },
    {
      key: 'open',
      head: t('adminEvaluations.suites.col_open'),
      quiet: true,
      cell: (entry) => (
        <Button
          size="small"
          kind={selectedTask === entry.task ? 'ink' : 'plain'}
          label={t('adminEvaluations.suites.open_one', { task: entry.task })}
          onPress={() => onSelectSuite(entry)}
        />
      ),
    },
  ];

  return (
    <Card
      level={2}
      title={t('adminEvaluations.suites.title')}
      anchor="suites-card"
      actions={
        <Segments
          label={t('adminEvaluations.suites.filter_label')}
          value={show}
          onChange={onShowChange}
          options={[
            {
              value: 'most_used',
              label: t('adminEvaluations.suites.filter_most_used'),
              anchor: 'suites-most-used',
              call: { operation: 'evaluation.list', input: { show: 'most_used' } },
            },
            {
              value: 'all',
              label: t('adminEvaluations.suites.filter_all'),
              anchor: 'suites-all',
              call: { operation: 'evaluation.list', input: { show: 'all' } },
            },
          ]}
        />
      }
      footer={<Note icon="lock">{t('adminEvaluations.suites.second_reader_note')}</Note>}
    >
      {suites.length === 0 ? (
        <Empty icon="flask">{t('adminEvaluations.suites.empty')}</Empty>
      ) : (
        <Table
          label={t('adminEvaluations.suites.title')}
          columns={columns}
          rows={suites}
          keyOf={(entry) => entry.task}
          anchorOf={(entry) => `suite-${entry.task}`}
          selected={selectedTask ?? undefined}
        />
      )}
    </Card>
  );
}

function CaseEditorModal({
  task,
  existing,
  onClose,
}: {
  task: EvalSuite['task'];
  existing: SuiteCase | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  const [key, setKey] = useState(existing?.key ?? '');
  const [job, setJob] = useState(existing?.input.job ?? '');
  const [expectedText, setExpectedText] = useState(
    existing === null ? '{}' : JSON.stringify(existing.expected, null, 2),
  );
  const firstGrader = existing?.graders[0];
  const [graderKind, setGraderKind] = useState<GraderKind>(firstGrader?.kind ?? 'judge');
  const [rubric, setRubric] = useState(firstGrader?.kind === 'judge' ? (firstGrader.rubric ?? '') : '');
  const [namedCheck, setNamedCheck] = useState(
    firstGrader?.kind === 'code' && firstGrader.check === 'named' ? firstGrader.name : 'has_citation',
  );
  const [tagsText, setTagsText] = useState(existing?.tags.join(', ') ?? '');
  const [origin, setOrigin] = useState<CaseOrigin>((existing?.came_from as CaseOrigin) ?? 'by_hand');
  const [runId, setRunId] = useState('');
  const [productType, setProductType] = useState(existing?.product_type ?? '');
  const [suiteRubric, setSuiteRubric] = useState('');

  const isDirty =
    key !== (existing?.key ?? '') ||
    job !== (existing?.input.job ?? '') ||
    tagsText !== (existing?.tags.join(', ') ?? '');

  useHold('dialog', true);
  useHold('dirty', isDirty);

  const saveCase = useAct('evaluation.case_save', {
    refresh: refreshEvals,
    onDone: () => onClose(),
  });

  let parsedExpected: Record<string, unknown> | null = null;
  try {
    const val: unknown = expectedText.trim() === '' ? {} : JSON.parse(expectedText);
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      parsedExpected = val as Record<string, unknown>;
    }
  } catch {
    parsedExpected = null;
  }

  const keyValid = /^[a-z0-9][a-z0-9._-]*$/.test(key.trim());
  const tags = tagsText
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const grader =
    graderKind === 'judge'
      ? { kind: 'judge' as const, ...(rubric.trim() === '' ? {} : { rubric: rubric.trim() }) }
      : graderKind === 'end_state'
        ? { kind: 'end_state' as const }
        : graderKind === 'person'
          ? { kind: 'person' as const }
          : { kind: 'code' as const, check: 'named' as const, name: namedCheck.trim() || 'check' };

  const valid =
    keyValid &&
    job.trim().length > 0 &&
    parsedExpected !== null &&
    (origin !== 'own_run' || runId.trim().length > 0);

  return (
    <Modal
      open
      title={
        existing === null
          ? t('adminEvaluations.case_form.title_new', { task })
          : t('adminEvaluations.case_form.title_edit', { key: existing.key })
      }
      closeLabel={t('adminEvaluations.result.one_case_close')}
      onClose={onClose}
      anchor="case-editor-modal"
      footer={
        <Row wrap gap={8}>
          <Button label={t('adminEvaluations.result.one_case_close')} onPress={onClose} />
          <ActButton
            act={saveCase}
            input={{
              task,
              case: {
                key: key.trim(),
                input: { job: job.trim() },
                expected: parsedExpected ?? {},
                graders: [grader],
                tags,
                product_type: productType === '' ? null : (productType as PlaybookType),
                came_from: origin,
                ...(origin === 'own_run' && runId.trim() !== '' ? { run_id: runId.trim() } : {}),
              },
              ...(suiteRubric.trim().length >= 10 ? { rubric: suiteRubric.trim() } : {}),
            }}
            label={t('adminEvaluations.case_form.save')}
            kind="ink"
            anchor="save-case"
            reason={valid ? undefined : t('adminEvaluations.case_form.invalid')}
            done={t('adminEvaluations.case_form.saved', { key: key.trim() })}
          />
        </Row>
      }
    >
      <Stack gap={12}>
        <Note icon="lock">{t('adminEvaluations.case_form.never_customer')}</Note>
        <Field label={t('adminEvaluations.case_form.key')} hint={t('adminEvaluations.case_form.key_hint')}>
          <Input value={key} anchor="case-key-input" onChange={setKey} />
        </Field>
        <Field label={t('adminEvaluations.case_form.job')}>
          <Textarea value={job} anchor="case-job-input" onChange={setJob} rows={3} />
        </Field>
        <Row wrap gap={8}>
          <Field label={t('adminEvaluations.case_form.came_from')}>
            <Select
              label={t('adminEvaluations.case_form.came_from')}
              closeLabel={t('adminEvaluations.result.one_case_close')}
              value={origin}
              anchor="case-origin-select"
              onChange={(v) => setOrigin(v as CaseOrigin)}
              options={caseOrigins.map((o) => ({ value: o, label: t(originWords[o]) }))}
            />
          </Field>
          <Field label={t('adminEvaluations.case_form.grader_kind')}>
            <Select
              label={t('adminEvaluations.case_form.grader_kind')}
              closeLabel={t('adminEvaluations.result.one_case_close')}
              value={graderKind}
              anchor="case-grader-select"
              onChange={(v) => setGraderKind(v as GraderKind)}
              options={(['judge', 'code', 'end_state', 'person'] as const).map((g) => ({
                value: g,
                label: t(graderWords[g]),
              }))}
            />
          </Field>
          <Field label={t('adminEvaluations.case_form.product_type')}>
            <Select
              label={t('adminEvaluations.case_form.product_type')}
              closeLabel={t('adminEvaluations.result.one_case_close')}
              value={productType}
              onChange={setProductType}
              options={[
                { value: '', label: t('adminEvaluations.case_form.any_product') },
                ...playbookTypes.map((p) => ({ value: p, label: t(playbookWords[p]) })),
              ]}
            />
          </Field>
        </Row>
        {origin === 'own_run' ? (
          <Field label={t('adminEvaluations.case_form.run_id')}>
            <Input value={runId} onChange={setRunId} />
          </Field>
        ) : null}
        {graderKind === 'judge' ? (
          <Field label={t('adminEvaluations.case_form.rubric')}>
            <Textarea value={rubric} onChange={setRubric} rows={2} />
          </Field>
        ) : null}
        {graderKind === 'code' ? (
          <Field label={t('adminEvaluations.case_form.named_check')}>
            <Input value={namedCheck} onChange={setNamedCheck} />
          </Field>
        ) : null}
        <Field label={t('adminEvaluations.case_form.tags')} hint={t('adminEvaluations.case_form.tags_hint')}>
          <Input value={tagsText} anchor="case-tags-input" onChange={setTagsText} />
        </Field>
        <Field label={t('adminEvaluations.case_form.expected')}>
          <Textarea value={expectedText} onChange={setExpectedText} rows={3} />
        </Field>
        <Field label={t('adminEvaluations.case_form.rubric')}>
          <Input value={suiteRubric} onChange={setSuiteRubric} />
        </Field>
      </Stack>
    </Modal>
  );
}

function SuiteDetailBody({ data }: { data: EvalSuite }) {
  const { t, format } = useWords();
  const [, setParams] = useParams();
  const [editing, setEditing] = useState<SuiteCase | null | 'new'>(null);
  const [removeReasons, setRemoveReasons] = useState<Readonly<Record<string, string>>>({});
  const [passBarText, setPassBarText] = useState(String(data.bars.pass_bar));
  const [maxDropText, setMaxDropText] = useState(String(data.bars.max_drop));
  const [barReason, setBarReason] = useState('');

  const removeCase = useAct('evaluation.case_remove', { refresh: refreshEvals });
  const saveCaseGuard = useAct('evaluation.case_save');
  const setGate = useAct('evaluation.gate_set', { refresh: refreshEvals });

  const [heldTask, setHeldTask] = useState(data.task);
  if (heldTask !== data.task) {
    setHeldTask(data.task);
    setPassBarText(String(data.bars.pass_bar));
    setMaxDropText(String(data.bars.max_drop));
    setBarReason('');
  }

  useEffect(() => {
    if (setGate.now.state === 'ok') setBarReason('');
  }, [setGate.now.state]);

  const passBarNum = Number.parseFloat(passBarText);
  const maxDropNum = Number.parseFloat(maxDropText);
  const barsValid =
    Number.isFinite(passBarNum) &&
    passBarNum >= 0 &&
    passBarNum <= 1 &&
    Number.isFinite(maxDropNum) &&
    maxDropNum >= 0 &&
    maxDropNum <= 1 &&
    barReason.trim().length > 0;

  const caseColumns: readonly Column<SuiteCase>[] = [
    {
      key: 'key',
      head: t('adminEvaluations.suite.col_key'),
      cell: (c) => (
        <Stack gap={2}>
          <Text face="mono" weight={600}>
            {c.key}
          </Text>
          {c.is_must_pass ? <Chip state="foul">{t('adminEvaluations.suite.must_pass')}</Chip> : null}
        </Stack>
      ),
    },
    {
      key: 'from',
      head: t('adminEvaluations.suite.col_from'),
      cell: (c) => (
        <Text size="small">
          {originWords[c.came_from as CaseOrigin] ? t(originWords[c.came_from as CaseOrigin]) : c.came_from}
        </Text>
      ),
    },
    {
      key: 'graders',
      head: t('adminEvaluations.suite.col_graders'),
      cell: (c) => (
        <Row wrap gap={4}>
          {c.graded_by.map((g) => (
            <Tag key={g}>{t(graderWords[g])}</Tag>
          ))}
        </Row>
      ),
    },
    {
      key: 'tags',
      head: t('adminEvaluations.suite.col_tags'),
      cell: (c) => (
        <Row wrap gap={4}>
          {c.tags.map((tag) => (
            <Tag key={tag}>{tag}</Tag>
          ))}
        </Row>
      ),
    },
    {
      key: 'actions',
      head: t('adminEvaluations.suite.col_actions'),
      quiet: true,
      cell: (c) => {
        const reason = removeReasons[c.key] ?? '';
        return (
          <Stack gap={6}>
            <Row wrap gap={6}>
              <Button
                size="small"
                kind="ghost"
                label={t('adminEvaluations.suite.edit_case_one', { key: c.key })}
                onPress={() => setEditing(c)}
              />
              <Input
                label={t('adminEvaluations.suite.remove_reason', { key: c.key })}
                value={reason}
                anchor={`remove-reason-${c.key}`}
                onChange={(v) => setRemoveReasons((all) => ({ ...all, [c.key]: v }))}
              />
              <ActButton
                act={removeCase}
                input={{ task: data.task, key: c.key, reason: reason.trim() }}
                size="small"
                kind="danger"
                label={t('adminEvaluations.suite.remove_case_one', { key: c.key })}
                anchor={`remove-case-${c.key}`}
                reason={reason.trim().length > 0 ? undefined : t('adminEvaluations.bars.invalid')}
                done={t('adminEvaluations.suite.remove_done', { key: c.key })}
              />
            </Row>
          </Stack>
        );
      },
    },
  ];

  const runColumns: readonly Column<EvalSuite['runs'][number]>[] = [
    {
      key: 'when',
      head: t('adminEvaluations.shadow.col_when'),
      cell: (r) => (
        <Text size="small" face="mono">
          {format.dateTime(r.started_at)}
        </Text>
      ),
    },
    {
      key: 'cand',
      head: t('adminEvaluations.result.col_candidate'),
      cell: (r) => (
        <Text size="small" face="mono">
          {`${r.candidate.provider} · ${r.candidate.model}`}
        </Text>
      ),
    },
    {
      key: 'score',
      head: t('adminEvaluations.result.col_score'),
      numeric: true,
      cell: (r) => (
        <Text size="small" face="mono">
          {r.score === null ? t('adminEvaluations.shadow.no_value') : format.percent(r.score)}
        </Text>
      ),
    },
    {
      key: 'state',
      head: t('adminEvaluations.suites.col_last'),
      cell: (r) => (
        <Chip state={r.state === 'failed' ? 'foul' : r.passed ? 'fair' : 'watch'}>
          {t(runStateWords[r.state])}
        </Chip>
      ),
    },
    {
      key: 'open',
      head: t('adminEvaluations.suites.col_open'),
      quiet: true,
      cell: (r) => (
        <Button
          size="small"
          kind="ghost"
          label={t('adminEvaluations.suite.open_run_one', { id: r.id.slice(0, 8) })}
          onPress={() => setParams({ task: data.task, run: r.id })}
        />
      ),
    },
  ];

  return (
    <Card
      level={2}
      title={t('adminEvaluations.suite.title', { task: data.task })}
      anchor="suite-detail"
      actions={
        <Button
          size="small"
          icon="plus"
          kind="ink"
          label={t('adminEvaluations.suite.add_case')}
          anchor="add-case"
          disabled={saveCaseGuard.whyNot !== null}
          reason={saveCaseGuard.whyNot ?? undefined}
          onPress={() => setEditing('new')}
        />
      }
    >
      <Stack gap={16}>
        <Text size="small" tone="dim">
          {data.measures}
        </Text>

        {data.rubrics.length === 0 ? null : (
          <Stack gap={6}>
            <Text size="small" weight={600}>
              {t('adminEvaluations.suite.rubric_title')}
            </Text>
            {data.rubrics.map((r) => (
              <Row key={r.rubric} wrap gap={8} align="center">
                <Chip state={r.is_calibrated ? 'fair' : 'watch'}>
                  {r.is_calibrated
                    ? t('adminEvaluations.suite.rubric_calibrated')
                    : t('adminEvaluations.suite.rubric_uncalibrated')}
                </Chip>
                <Text size="small">{r.rubric}</Text>
              </Row>
            ))}
          </Stack>
        )}

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminEvaluations.suite.cases_title', { count: data.cases.length })}
          </Text>
          {data.cases.length === 0 ? (
            <Empty icon="flask">{t('adminEvaluations.suite.cases_empty')}</Empty>
          ) : (
            <Table
              label={t('adminEvaluations.suite.cases_title', { count: data.cases.length })}
              columns={caseColumns}
              rows={data.cases}
              keyOf={(c) => c.key}
              anchorOf={(c) => `case-${c.key}`}
            />
          )}
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminEvaluations.bars.title')}
          </Text>
          <Row wrap gap={8} align="end">
            <Field label={t('adminEvaluations.bars.pass_bar')}>
              <Input value={passBarText} anchor="gate-pass-bar" onChange={setPassBarText} />
            </Field>
            <Field label={t('adminEvaluations.bars.max_drop')}>
              <Input value={maxDropText} anchor="gate-max-drop" onChange={setMaxDropText} />
            </Field>
            <Field label={t('adminEvaluations.bars.reason')}>
              <Input value={barReason} anchor="gate-reason" onChange={setBarReason} />
            </Field>
            <ActButton
              act={setGate}
              input={{
                task: data.task,
                pass_bar: Number.isFinite(passBarNum) ? passBarNum : data.bars.pass_bar,
                max_drop: Number.isFinite(maxDropNum) ? maxDropNum : data.bars.max_drop,
                reason: barReason.trim(),
              }}
              label={t('adminEvaluations.bars.save')}
              kind="danger"
              anchor="save-gate-bars"
              reason={barsValid ? undefined : t('adminEvaluations.bars.invalid')}
              done={t('adminEvaluations.bars.done')}
            />
          </Row>
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminEvaluations.suite.runs_title')}
          </Text>
          {data.runs.length === 0 ? (
            <Empty icon="clock">{t('adminEvaluations.suite.runs_empty')}</Empty>
          ) : (
            <Table
              label={t('adminEvaluations.suite.runs_title')}
              columns={runColumns}
              rows={data.runs}
              keyOf={(r) => r.id}
            />
          )}
        </Stack>
      </Stack>

      {editing === null ? null : (
        <CaseEditorModal
          task={data.task}
          existing={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

export function SuiteDetailCard({ task, suiteId }: { task: string | null; suiteId: string | null }) {
  const { t } = useWords();
  const parsedTask = task === null ? null : modelTaskSchema.safeParse(task);
  const input = parsedTask?.success
    ? { task: parsedTask.data }
    : suiteId !== null
      ? { evaluation_id: suiteId }
      : null;

  const read = useRead('evaluation.get', input, { events: [] });

  if (input === null) {
    return (
      <Card level={2} title={t('adminEvaluations.suites.title')} anchor="suite-detail">
        <Note state="foul">{t('adminEvaluations.suite.not_found')}</Note>
      </Card>
    );
  }

  return <Reading read={read}>{(data) => <SuiteDetailBody data={data} />}</Reading>;
}

export function RunSuiteModal({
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

  const [task, setTask] = useState(defaultTask ?? suites[0]?.task ?? 'drafter.write');
  const [routeVersionText, setRouteVersionText] = useState('');
  const [placeText, setPlaceText] = useState('0');
  const [playbookType, setPlaybookType] = useState('');
  const [playbookVersionText, setPlaybookVersionText] = useState('');
  const [broughtCase, setBroughtCase] = useState('');

  const runEval = useAct('evaluation.run', {
    refresh: refreshEvals,
    onDone: (created) => {
      setParams({ task: created.task, run: created.id });
      onClose();
    },
  });

  const parsedTask = modelTaskSchema.safeParse(task);
  const routeVersion = Number.parseInt(routeVersionText, 10);
  const place = Number.parseInt(placeText, 10);
  const pbVersion = Number.parseInt(playbookVersionText, 10);
  const hasPlaybook = playbookType !== '' && Number.isFinite(pbVersion) && pbVersion > 0;

  return (
    <Modal
      open
      title={t('adminEvaluations.run_form.title')}
      closeLabel={t('adminEvaluations.result.one_case_close')}
      onClose={onClose}
      anchor="run-suite-modal"
      footer={
        <Row wrap gap={8}>
          <Button label={t('adminEvaluations.result.one_case_close')} onPress={onClose} />
          <ActButton
            act={runEval}
            input={{
              task: parsedTask.success ? parsedTask.data : undefined,
              ...(Number.isFinite(routeVersion) && routeVersion > 0 ? { route_version: routeVersion } : {}),
              place: Number.isFinite(place) && place >= 0 ? place : 0,
              ...(hasPlaybook
                ? { playbook: { product_type: playbookType as PlaybookType, version: pbVersion } }
                : {}),
              ...(broughtCase.trim() === '' ? {} : { brought_case: broughtCase.trim() }),
            }}
            label={t('adminEvaluations.run_form.submit')}
            kind="danger"
            anchor="submit-run-eval"
            reason={parsedTask.success ? undefined : t('adminEvaluations.run_form.invalid')}
            done={t('adminEvaluations.run_form.started')}
          />
        </Row>
      }
    >
      <Stack gap={12}>
        <Field label={t('adminEvaluations.run_form.task')}>
          <Select
            label={t('adminEvaluations.run_form.task')}
            closeLabel={t('adminEvaluations.result.one_case_close')}
            value={task}
            anchor="run-task-select"
            onChange={setTask}
            options={suites.map((s) => ({ value: s.task, label: s.task }))}
          />
        </Field>
        <Row wrap gap={8}>
          <Field label={t('adminEvaluations.run_form.route_version')}>
            <Input value={routeVersionText} anchor="run-route-version" onChange={setRouteVersionText} />
          </Field>
          <Field label={t('adminEvaluations.run_form.place')}>
            <Input value={placeText} anchor="run-place" onChange={setPlaceText} />
          </Field>
        </Row>
        <Row wrap gap={8}>
          <Field label={t('adminEvaluations.run_form.playbook_type')}>
            <Select
              label={t('adminEvaluations.run_form.playbook_type')}
              closeLabel={t('adminEvaluations.result.one_case_close')}
              value={playbookType}
              onChange={setPlaybookType}
              options={[
                { value: '', label: t('adminEvaluations.case_form.any_product') },
                ...playbookTypes.map((p) => ({ value: p, label: t(playbookWords[p]) })),
              ]}
            />
          </Field>
          <Field label={t('adminEvaluations.run_form.playbook_version')}>
            <Input value={playbookVersionText} onChange={setPlaybookVersionText} />
          </Field>
        </Row>
        <Field label={t('adminEvaluations.run_form.brought_case')}>
          <Input value={broughtCase} onChange={setBroughtCase} />
        </Field>
      </Stack>
    </Modal>
  );
}
