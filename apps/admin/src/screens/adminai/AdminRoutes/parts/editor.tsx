/** Section 02: Route editor, task settings, promotion, rollback, and shadow controls. Chapter 18b section 5.9. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  type Column,
  Facts,
  Field,
  Input,
  Link,
  Note,
  Row,
  Segments,
  Select,
  Stack,
  Table,
  Tag,
  Text,
} from '@superseo/ui';
import { useEffect, useState } from 'react';
import {
  type Effort,
  errorKinds,
  fallbackWords,
  knownProviders,
  knownTiers,
  type ModelTier,
  needWords,
  providerRuleWords,
  type RouteDetail,
  type RouteKind,
  type RouteRule,
  refreshRoutes,
  routeKindWords,
  signalWords,
  skipWords,
  tierWords,
  verdictWords,
} from './routes.ts';

const { useRead, useAct, useParams, useGo } = screenHooks('AdminRoutes');

interface DraftPair {
  readonly key: string;
  readonly provider: 'anthropic' | 'gemini';
  readonly tier: ModelTier;
  readonly effort: Effort | '';
  readonly max_output_tokens: string;
}

interface DraftRule {
  readonly key: string;
  readonly input_tokens_from: string;
  readonly input_tokens_below: string;
  readonly has_images: boolean;
  readonly attempt_from: string;
  readonly pair: string;
}

const toDraftPairs = (data: RouteDetail): DraftPair[] =>
  data.route.pairs.map((pair, idx) => ({
    key: `${idx}-${pair.provider}-${pair.model}`,
    provider: pair.provider === 'gemini' ? 'gemini' : 'anthropic',
    tier: pair.tier ?? 'balanced',
    effort: pair.settings.effort ?? '',
    max_output_tokens:
      pair.settings.max_output_tokens === null ? '' : String(pair.settings.max_output_tokens),
  }));

const toDraftRules = (data: RouteDetail): DraftRule[] =>
  data.route.rules.map((rule, idx) => ({
    key: `rule-${idx}`,
    input_tokens_from: rule.when.input_tokens_from === undefined ? '' : String(rule.when.input_tokens_from),
    input_tokens_below:
      rule.when.input_tokens_below === undefined ? '' : String(rule.when.input_tokens_below),
    has_images: rule.when.has_images ?? false,
    attempt_from: rule.when.attempt_from === undefined ? '' : String(rule.when.attempt_from),
    pair: String(rule.pair),
  }));

function RouteEditorBody({ data }: { data: RouteDetail }) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const go = useGo();
  const { task, route, numbers, promotion, shadow, problems } = data;

  const [kind, setKind] = useState<RouteKind>(route.kind);
  const [pairs, setPairs] = useState<DraftPair[]>(() => toDraftPairs(data));
  const [rules, setRules] = useState<DraftRule[]>(() => toDraftRules(data));
  const [draftNote, setDraftNote] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [newProvider, setNewProvider] = useState<'anthropic' | 'gemini'>('anthropic');
  const [newTier, setNewTier] = useState<ModelTier>('balanced');

  const [deadlineText, setDeadlineText] = useState(String(route.deadline_ms));
  const [retriesText, setRetriesText] = useState(String(route.retries));
  const [taskNote, setTaskNote] = useState('');
  const [taskError, setTaskError] = useState<string | null>(null);

  const [overrideReason, setOverrideReason] = useState('');
  const [rollbackReason, setRollbackReason] = useState('');
  const [shadowShare, setShadowShare] = useState('0.2');
  const [shadowCeiling, setShadowCeiling] = useState('5000000');
  const [shadowDays, setShadowDays] = useState('7');
  const [shadowError, setShadowError] = useState<string | null>(null);

  const versionKey = `${task.task}:${route.version}`;
  const [heldKey, setHeldKey] = useState(versionKey);
  if (heldKey !== versionKey) {
    setHeldKey(versionKey);
    setKind(route.kind);
    setPairs(toDraftPairs(data));
    setRules(toDraftRules(data));
    setDeadlineText(String(route.deadline_ms));
    setRetriesText(String(route.retries));
    setDraftNote('');
    setDraftError(null);
    setTaskNote('');
    setTaskError(null);
  }

  const basePairs = toDraftPairs(data);
  const isPairsDirty =
    kind !== route.kind ||
    draftNote.trim() !== '' ||
    pairs.length !== basePairs.length ||
    pairs.some((p, i) => {
      const b = basePairs[i];
      return (
        b === undefined ||
        p.provider !== b.provider ||
        p.tier !== b.tier ||
        p.effort !== b.effort ||
        p.max_output_tokens !== b.max_output_tokens
      );
    }) ||
    rules.length !== route.rules.length;

  // Hold agents back while the route editor has unsaved edits (18b section 5.9).
  useHold('dirty', isPairsDirty);

  const saveDraft = useAct('model.route_draft_save', { refresh: refreshRoutes });
  const updateTask = useAct('model.task_update', { refresh: refreshRoutes });
  const promote = useAct('model.route_set', { refresh: refreshRoutes });
  const rollback = useAct('model.route_rollback', { refresh: refreshRoutes });
  const startShadow = useAct('model.shadow_start', {
    refresh: refreshRoutes,
    onDone: (created) => {
      go.to('AdminEvaluations', { task: created.task, shadow: created.id });
    },
  });

  const shadowRead = useRead(
    'model.shadow_get',
    shadow === null ? null : { shadow_run_id: shadow.id, requests: 20 },
    { events: [] },
  );

  useEffect(() => {
    if (saveDraft.now.state === 'ok') {
      setDraftNote('');
      setDraftError(null);
    }
  }, [saveDraft.now.state]);

  useEffect(() => {
    if (updateTask.now.state === 'ok') {
      setTaskNote('');
      setTaskError(null);
    }
  }, [updateTask.now.state]);

  const distinctProviders = new Set(pairs.map((p) => p.provider));
  const isSecondReaderOneProvider = task.task === 'reviewer.second' && distinctProviders.size < 2;
  const firstOriginalPair = route.pairs[0];
  const hasFirstPairMissing = firstOriginalPair !== undefined && firstOriginalPair.missing.length > 0;

  const builtPairs = pairs.map((p) => {
    const maxOut = Number.parseInt(p.max_output_tokens, 10);
    return {
      provider: p.provider,
      tier: p.tier,
      settings: {
        effort: p.effort === '' ? null : p.effort,
        max_output_tokens: Number.isFinite(maxOut) && maxOut > 0 ? maxOut : null,
      },
    };
  });

  const builtRules: RouteRule[] = rules.flatMap((r) => {
    const when: Record<string, unknown> = {};
    const from = Number.parseInt(r.input_tokens_from, 10);
    const below = Number.parseInt(r.input_tokens_below, 10);
    const attempt = Number.parseInt(r.attempt_from, 10);
    const pairIdx = Number.parseInt(r.pair, 10);
    if (Number.isFinite(from) && from >= 0) when.input_tokens_from = from;
    if (Number.isFinite(below) && below > 0) when.input_tokens_below = below;
    if (r.has_images) when.has_images = true;
    if (Number.isFinite(attempt) && attempt > 0) when.attempt_from = attempt;
    if (Object.keys(when).length === 0) return [];
    return [{ when, pair: Number.isFinite(pairIdx) && pairIdx >= 0 ? pairIdx : 0 }];
  });

  const draftInput = {
    task: task.task,
    ...(route.state === 'draft' && route.shadow === null ? { version: route.version } : {}),
    kind,
    pairs: builtPairs,
    rules: kind === 'rule' ? builtRules : [],
    note: draftNote.trim(),
  };

  const canSaveDraftReason =
    pairs.length === 0
      ? t('adminRoutes.pairs.need_pair')
      : isSecondReaderOneProvider
        ? t('adminRoutes.pairs.need_two_providers')
        : draftNote.trim().length === 0
          ? t('adminRoutes.pairs.need_note')
          : undefined;

  const deadlineNum = Number.parseInt(deadlineText, 10);
  const retriesNum = Number.parseInt(retriesText, 10);
  const taskUpdateValid =
    Number.isFinite(deadlineNum) &&
    deadlineNum >= 100 &&
    deadlineNum <= 600_000 &&
    Number.isFinite(retriesNum) &&
    retriesNum >= 0 &&
    retriesNum <= 5 &&
    taskNote.trim().length > 0;

  const shareNum = Number.parseFloat(shadowShare);
  const ceilingNum = Number.parseInt(shadowCeiling, 10);
  const daysNum = Number.parseInt(shadowDays, 10);
  const shadowStartValid =
    Number.isFinite(shareNum) &&
    shareNum >= 0.001 &&
    shareNum <= 1 &&
    Number.isFinite(ceilingNum) &&
    ceilingNum > 0 &&
    Number.isFinite(daysNum) &&
    daysNum >= 1 &&
    daysNum <= 7;

  const pairRows = pairs.map((draft, index) => ({
    draft,
    index,
    live: route.pairs[index],
    num: numbers.find((n) => n.place === index),
  }));

  const pairColumns: readonly Column<(typeof pairRows)[number]>[] = [
    {
      key: 'order',
      head: t('adminRoutes.pairs.col_order'),
      cell: ({ index }) => (
        <Text face="mono" weight={600}>
          {String(index + 1)}
        </Text>
      ),
    },
    {
      key: 'pair',
      head: t('adminRoutes.pairs.col_pair'),
      cell: ({ draft, live }) => (
        <Stack gap={4}>
          <Tag>{`${draft.provider} · ${t(tierWords[draft.tier])}`}</Tag>
          {live?.skipped == null ? null : <Chip state="watch">{t(skipWords[live.skipped])}</Chip>}
          {live !== undefined && live.missing.length > 0 ? (
            <Text size="tiny" tone="foul">
              {live.missing.map((m) => t(needWords[m])).join(', ')}
            </Text>
          ) : null}
        </Stack>
      ),
    },
    {
      key: 'effort',
      head: t('adminRoutes.pairs.col_effort'),
      cell: ({ draft, index }) => (
        <Select
          label={t('adminRoutes.pairs.effort_aria', { n: index + 1 })}
          closeLabel={t('adminRoutes.compare.close')}
          value={draft.effort}
          onChange={(next) =>
            setPairs((all) =>
              all.map((one, i) => (i === index ? { ...one, effort: next as Effort | '' } : one)),
            )
          }
          options={[
            { value: '', label: t('adminRoutes.effort.default') },
            { value: 'low', label: t('adminRoutes.effort.low') },
            { value: 'medium', label: t('adminRoutes.effort.medium') },
            { value: 'high', label: t('adminRoutes.effort.high') },
          ]}
        />
      ),
    },
    {
      key: 'max_out',
      head: t('adminRoutes.pairs.col_max_out'),
      cell: ({ draft, index }) => (
        <Input
          label={t('adminRoutes.pairs.max_out_aria', { n: index + 1 })}
          value={draft.max_output_tokens}
          anchor={`pair-max-out-${index}`}
          onChange={(next) =>
            setPairs((all) => all.map((one, i) => (i === index ? { ...one, max_output_tokens: next } : one)))
          }
        />
      ),
    },
    {
      key: 'share',
      head: t('adminRoutes.pairs.col_share'),
      numeric: true,
      cell: ({ num }) => (
        <Text face="mono" size="small">
          {num?.share == null ? t('adminRoutes.pairs.none_data') : format.percent(num.share)}
        </Text>
      ),
    },
    {
      key: 'cost',
      head: t('adminRoutes.pairs.col_cost'),
      numeric: true,
      cell: ({ num }) => (
        <Text face="mono" size="small">
          {num?.cost_per_answer_micros == null
            ? t('adminRoutes.pairs.none_data')
            : format.money(num.cost_per_answer_micros)}
        </Text>
      ),
    },
    {
      key: 'median',
      head: t('adminRoutes.pairs.col_median'),
      numeric: true,
      cell: ({ num }) => (
        <Text face="mono" size="small">
          {num?.median_ms == null
            ? t('adminRoutes.pairs.none_data')
            : t('adminRoutes.tasks.ms', { ms: format.number(num.median_ms) })}
        </Text>
      ),
    },
    {
      key: 'signals',
      head: t('adminRoutes.pairs.col_quality'),
      cell: ({ num }) =>
        num === undefined || (num.signals.length === 0 && num.fallbacks === 0) ? (
          <Text size="small" tone="faint">
            {t('adminRoutes.pairs.none_data')}
          </Text>
        ) : (
          <Stack gap={2}>
            {num.signals.map((sig) => (
              <Text key={sig.signal} size="tiny">
                {t(signalWords[sig.signal], { count: sig.count, of: sig.of })}
              </Text>
            ))}
            {num.fallbacks > 0 ? (
              <Text size="tiny" tone="watch">
                {t('adminRoutes.pairs.fallbacks', { count: num.fallbacks })}
              </Text>
            ) : null}
          </Stack>
        ),
    },
    {
      key: 'actions',
      head: t('adminRoutes.pairs.col_actions'),
      quiet: true,
      cell: ({ index }) => (
        <Row gap={4}>
          <Button
            size="small"
            kind="ghost"
            label={t('adminRoutes.pairs.move_up', { n: index + 1 })}
            disabled={index === 0}
            onPress={() =>
              setPairs((all) => {
                if (index === 0) return all;
                const copy = [...all];
                const prev = copy[index - 1];
                const cur = copy[index];
                if (prev !== undefined && cur !== undefined) {
                  copy[index - 1] = cur;
                  copy[index] = prev;
                }
                return copy;
              })
            }
          />
          <Button
            size="small"
            kind="ghost"
            label={t('adminRoutes.pairs.move_down', { n: index + 1 })}
            disabled={index === pairs.length - 1}
            onPress={() =>
              setPairs((all) => {
                if (index >= all.length - 1) return all;
                const copy = [...all];
                const next = copy[index + 1];
                const cur = copy[index];
                if (next !== undefined && cur !== undefined) {
                  copy[index + 1] = cur;
                  copy[index] = next;
                }
                return copy;
              })
            }
          />
          <Button
            size="small"
            kind="ghost"
            label={t('adminRoutes.pairs.remove', { n: index + 1 })}
            disabled={pairs.length <= 1}
            onPress={() => setPairs((all) => all.filter((_, i) => i !== index))}
          />
        </Row>
      ),
    },
  ];

  const versionOptions = [
    ...(data.active_version === null
      ? []
      : [
          {
            value: String(data.active_version),
            label: t('adminRoutes.state.active', { version: data.active_version }),
          },
        ]),
    ...data.drafts
      .filter((v) => v !== data.active_version)
      .map((v) => ({
        value: String(v),
        label: t('adminRoutes.state.draft', { version: v }),
      })),
  ];

  const promoteBlocked = promotion !== null && !promotion.is_met;
  const canOverride =
    promotion?.missing.every((m) => m.can_be_overridden) === true && overrideReason.trim().length > 0;

  return (
    <Card
      level={2}
      title={t('adminRoutes.editor.title', { task: task.task })}
      anchor="route-editor"
      actions={
        <Row wrap gap={8}>
          <Chip state={route.state === 'active' ? 'fair' : route.state === 'draft' ? 'sea' : 'plain'}>
            {route.state === 'active'
              ? t('adminRoutes.state.active', { version: route.version })
              : route.state === 'draft'
                ? t('adminRoutes.state.draft', { version: route.version })
                : t('adminRoutes.state.earlier', { version: route.version })}
          </Chip>
          {versionOptions.length > 1 ? (
            <Select
              label={t('adminRoutes.editor.version_select')}
              closeLabel={t('adminRoutes.compare.close')}
              value={String(route.version)}
              anchor="version-select"
              onChange={(next) => {
                const parsed = Number.parseInt(next, 10);
                if (Number.isFinite(parsed)) setParams({ version: parsed });
              }}
              options={versionOptions}
            />
          ) : null}
        </Row>
      }
    >
      <Stack gap={16}>
        <Text size="small" tone="dim">
          {task.does}
        </Text>

        {route.is_starting_guess ? (
          <Note state="watch">{t('adminRoutes.editor.starting_guess_note')}</Note>
        ) : null}
        {isSecondReaderOneProvider ? (
          <Note
            state="foul"
            title={t('adminRoutes.editor.second_reader_warning')}
            anchor="second-reader-warn"
          >
            {t('adminRoutes.editor.second_reader_body')}
          </Note>
        ) : route.has_one_provider ? (
          <Note state="watch" title={t('adminRoutes.editor.one_provider_warning')}>
            {t('adminRoutes.editor.one_provider_body')}
          </Note>
        ) : null}
        {hasFirstPairMissing ? (
          <Note state="foul">
            {t('adminRoutes.editor.first_pair_missing', {
              missing: firstOriginalPair.missing.map((m) => t(needWords[m])).join(', '),
            })}
          </Note>
        ) : null}
        {route.override === null ? null : (
          <Note state="watch">
            {t('adminRoutes.editor.override_note', { reason: route.override.reason })}
          </Note>
        )}
        {route.rolled_back === null ? null : (
          <Note state="foul">
            {t('adminRoutes.editor.rolled_back_note', {
              at: format.dateTime(route.rolled_back.at),
              reason: route.rolled_back.reason,
            })}
          </Note>
        )}
        {problems.map((problem) => (
          <Note
            key={`${problem.place ?? 'all'}-${problem.why}`}
            state={problem.refuses ? 'foul' : 'watch'}
            title={
              problem.refuses
                ? t('adminRoutes.editor.problem_refuses')
                : t('adminRoutes.editor.problem_warns')
            }
          >
            {problem.why}
          </Note>
        ))}

        <Facts
          items={[
            {
              key: 'used_by',
              term: t('adminRoutes.editor.used_by'),
              value: task.used_by.join(', '),
            },
            {
              key: 'needs',
              term: t('adminRoutes.editor.needs_label'),
              value:
                task.needs.length === 0 ? (
                  <Text size="small" tone="dim">
                    {t('adminRoutes.editor.needs_none')}
                  </Text>
                ) : (
                  <Row wrap gap={4}>
                    {task.needs.map((need) => (
                      <Tag key={need}>{t(needWords[need])}</Tag>
                    ))}
                  </Row>
                ),
            },
            ...(task.provider_rule === null
              ? []
              : [
                  {
                    key: 'provider_rule',
                    term: t('adminRoutes.editor.fallback'),
                    value: t(providerRuleWords[task.provider_rule]),
                  },
                ]),
            {
              key: 'fallback',
              term: t('adminRoutes.editor.fallback'),
              value: t(fallbackWords[task.fallback]),
            },
            ...(task.when_none_answers === null
              ? []
              : [
                  {
                    key: 'when_none',
                    term: t('adminRoutes.editor.when_none'),
                    value: task.when_none_answers,
                  },
                ]),
          ]}
        />

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminRoutes.editor.kind_label')}
          </Text>
          <Segments
            label={t('adminRoutes.editor.kind_label')}
            value={kind}
            onChange={(next) => setKind(next)}
            options={(['fixed', 'rule', 'decision'] as const).map((value) => ({
              value,
              label: t(routeKindWords[value]),
              anchor: `kind-${value}`,
            }))}
          />
        </Stack>

        <Table
          label={t('adminRoutes.editor.title', { task: task.task })}
          columns={pairColumns}
          rows={pairRows}
          keyOf={({ draft }) => draft.key}
          anchorOf={({ index }) => `pair-${index}`}
        />

        <Row wrap gap={8} align="end">
          <Field label={t('adminRoutes.pairs.provider_label')}>
            <Select
              label={t('adminRoutes.pairs.provider_label')}
              closeLabel={t('adminRoutes.compare.close')}
              value={newProvider}
              anchor="add-pair-provider"
              onChange={(v) => setNewProvider(v === 'gemini' ? 'gemini' : 'anthropic')}
              options={knownProviders.map((p) => ({ value: p, label: p }))}
            />
          </Field>
          <Field label={t('adminRoutes.pairs.tier_label')}>
            <Select
              label={t('adminRoutes.pairs.tier_label')}
              closeLabel={t('adminRoutes.compare.close')}
              value={newTier}
              anchor="add-pair-tier"
              onChange={(v) => setNewTier(v as ModelTier)}
              options={knownTiers.map((tier) => ({ value: tier, label: t(tierWords[tier]) }))}
            />
          </Field>
          <Button
            label={t('adminRoutes.pairs.add_button')}
            anchor="add-pair"
            disabled={pairs.length >= 10}
            onPress={() =>
              setPairs((all) => [
                ...all,
                {
                  key: `added-${all.length}-${newProvider}-${newTier}`,
                  provider: newProvider,
                  tier: newTier,
                  effort: '',
                  max_output_tokens: '',
                },
              ])
            }
          />
        </Row>

        {kind === 'rule' ? (
          <Stack gap={8}>
            <Text size="small" weight={600}>
              {t('adminRoutes.rules.title')}
            </Text>
            <Text size="tiny" tone="dim">
              {t('adminRoutes.rules.about')}
            </Text>
            {rules.length === 0 ? (
              <Text size="small" tone="faint">
                {t('adminRoutes.rules.empty')}
              </Text>
            ) : (
              rules.map((rule, idx) => (
                <Row key={rule.key} wrap gap={8} align="end">
                  <Field label={t('adminRoutes.rules.min_tokens')}>
                    <Input
                      value={rule.input_tokens_from}
                      onChange={(v) =>
                        setRules((all) =>
                          all.map((one, i) => (i === idx ? { ...one, input_tokens_from: v } : one)),
                        )
                      }
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.max_tokens')}>
                    <Input
                      value={rule.input_tokens_below}
                      onChange={(v) =>
                        setRules((all) =>
                          all.map((one, i) => (i === idx ? { ...one, input_tokens_below: v } : one)),
                        )
                      }
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.attempt_from')}>
                    <Input
                      value={rule.attempt_from}
                      onChange={(v) =>
                        setRules((all) =>
                          all.map((one, i) => (i === idx ? { ...one, attempt_from: v } : one)),
                        )
                      }
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.target_pair')}>
                    <Select
                      label={t('adminRoutes.rules.target_pair')}
                      closeLabel={t('adminRoutes.compare.close')}
                      value={rule.pair}
                      onChange={(v) =>
                        setRules((all) => all.map((one, i) => (i === idx ? { ...one, pair: v } : one)))
                      }
                      options={pairs.map((_, pIdx) => ({ value: String(pIdx), label: String(pIdx + 1) }))}
                    />
                  </Field>
                  <Button
                    size="small"
                    kind="ghost"
                    label={t('adminRoutes.rules.remove', { n: idx + 1 })}
                    onPress={() => setRules((all) => all.filter((_, i) => i !== idx))}
                  />
                </Row>
              ))
            )}
            <Row>
              <Button
                size="small"
                label={t('adminRoutes.rules.add')}
                onPress={() =>
                  setRules((all) => [
                    ...all,
                    {
                      key: `new-rule-${all.length}`,
                      input_tokens_from: '1000',
                      input_tokens_below: '',
                      has_images: false,
                      attempt_from: '',
                      pair: '0',
                    },
                  ])
                }
              />
            </Row>
          </Stack>
        ) : null}

        <Stack gap={8}>
          <Field label={t('adminRoutes.pairs.draft_note')} error={draftError ?? undefined}>
            <Input
              value={draftNote}
              anchor="draft-note"
              placeholder={t('adminRoutes.pairs.draft_note_placeholder')}
              onChange={(v) => {
                setDraftNote(v);
                setDraftError(null);
              }}
            />
          </Field>
          <Row wrap gap={8}>
            <ActButton
              act={saveDraft}
              input={draftInput}
              label={t('adminRoutes.pairs.save_draft')}
              kind="ink"
              anchor="save-draft"
              reason={canSaveDraftReason}
              done={
                saveDraft.now.state === 'ok'
                  ? t('adminRoutes.pairs.save_draft_done', { version: saveDraft.now.data.version })
                  : undefined
              }
            />
            {isPairsDirty ? (
              <Button
                label={t('adminRoutes.pairs.reset')}
                kind="ghost"
                onPress={() => {
                  setKind(route.kind);
                  setPairs(toDraftPairs(data));
                  setRules(toDraftRules(data));
                  setDraftNote('');
                  setDraftError(null);
                }}
              />
            ) : null}
          </Row>
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminRoutes.settings.title')}
          </Text>
          <Row wrap gap={8} align="end">
            <Field label={t('adminRoutes.settings.deadline')}>
              <Input
                value={deadlineText}
                anchor="task-deadline"
                onChange={(v) => {
                  setDeadlineText(v);
                  setTaskError(null);
                }}
              />
            </Field>
            <Field label={t('adminRoutes.settings.retries')}>
              <Input
                value={retriesText}
                anchor="task-retries"
                onChange={(v) => {
                  setRetriesText(v);
                  setTaskError(null);
                }}
              />
            </Field>
            <Field label={t('adminRoutes.settings.note')} error={taskError ?? undefined}>
              <Input
                value={taskNote}
                anchor="task-note"
                onChange={(v) => {
                  setTaskNote(v);
                  setTaskError(null);
                }}
              />
            </Field>
            <ActButton
              act={updateTask}
              input={{
                task: task.task,
                deadline_ms: Number.isFinite(deadlineNum) ? deadlineNum : route.deadline_ms,
                retries: Number.isFinite(retriesNum) ? retriesNum : route.retries,
                note: taskNote.trim(),
              }}
              label={t('adminRoutes.settings.save')}
              anchor="save-task-settings"
              reason={taskUpdateValid ? undefined : t('adminRoutes.settings.invalid')}
              done={
                updateTask.now.state === 'ok'
                  ? t('adminRoutes.settings.done', { version: updateTask.now.data.version })
                  : undefined
              }
            />
          </Row>
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminRoutes.errors.title')}
          </Text>
          <Facts
            items={errorKinds.map(([key, word]) => ({
              key,
              term: key,
              value: t(word),
            }))}
          />
        </Stack>

        <Stack gap={12}>
          <Text size="small" weight={600}>
            {t('adminRoutes.gate.title')}
          </Text>
          {promotion === null ? null : promotion.is_met ? (
            <Note state="fair">{t('adminRoutes.gate.met')}</Note>
          ) : (
            <Note state="watch" title={t('adminRoutes.gate.not_met')}>
              <Stack gap={4}>
                {promotion.missing.map((m) => (
                  <Text key={`${m.place}-${m.needs}`} size="small">
                    {`${m.provider} · ${m.model}: ${t(
                      m.needs === 'evaluation'
                        ? 'adminRoutes.gate.needs_evaluation'
                        : 'adminRoutes.gate.needs_shadow',
                    )} — ${m.why}`}
                  </Text>
                ))}
              </Stack>
            </Note>
          )}

          {shadow === null ? null : (
            <Note
              state="sea"
              title={t('adminRoutes.gate.shadow_live', { version: shadow.candidate_version ?? 0 })}
              actions={
                <Link href={go.to('AdminEvaluations', { task: task.task, shadow: shadow.id })}>
                  {t('adminRoutes.gate.open_shadow')}
                </Link>
              }
            >
              {shadowRead.data == null
                ? t('adminRoutes.gate.shadow_verdict', { verdict: t(verdictWords[shadow.verdict]) })
                : t('adminRoutes.gate.shadow_counts', {
                    sampled: shadowRead.data.comparison.sampled,
                    graded: shadowRead.data.comparison.graded,
                    spent: format.money(shadowRead.data.spent_micros),
                    ceiling: format.money(shadowRead.data.cost_ceiling_micros),
                  })}
            </Note>
          )}

          {route.state !== 'active' ? (
            <Row wrap gap={8} align="end">
              <Field label={t('adminRoutes.gate.override_label')} hint={t('adminRoutes.gate.override_hint')}>
                <Input value={overrideReason} anchor="override-reason" onChange={setOverrideReason} />
              </Field>
              <ActButton
                act={promote}
                input={{
                  task: task.task,
                  version: route.version,
                  ...(overrideReason.trim() === '' ? {} : { override_reason: overrideReason.trim() }),
                }}
                label={t('adminRoutes.gate.promote', { version: route.version })}
                kind="ink"
                anchor="promote-route"
                reason={promoteBlocked && !canOverride ? t('adminRoutes.gate.not_met') : undefined}
                done={t('adminRoutes.gate.promote_done', { version: route.version })}
              />
            </Row>
          ) : null}

          {route.state === 'draft' && shadow === null ? (
            <Row wrap gap={8} align="end">
              <Field label={t('adminRoutes.gate.shadow_share')}>
                <Input
                  value={shadowShare}
                  anchor="shadow-share"
                  onChange={(v) => {
                    setShadowShare(v);
                    setShadowError(null);
                  }}
                />
              </Field>
              <Field label={t('adminRoutes.gate.shadow_ceiling')}>
                <Input
                  value={shadowCeiling}
                  anchor="shadow-ceiling"
                  onChange={(v) => {
                    setShadowCeiling(v);
                    setShadowError(null);
                  }}
                />
              </Field>
              <Field label={t('adminRoutes.gate.shadow_days')} error={shadowError ?? undefined}>
                <Input
                  value={shadowDays}
                  anchor="shadow-days"
                  onChange={(v) => {
                    setShadowDays(v);
                    setShadowError(null);
                  }}
                />
              </Field>
              <ActButton
                act={startShadow}
                input={{
                  task: task.task,
                  version: route.version,
                  live_share: Number.isFinite(shareNum) ? shareNum : 0.2,
                  cost_ceiling_micros: Number.isFinite(ceilingNum) ? ceilingNum : 5_000_000,
                  days: Number.isFinite(daysNum) ? daysNum : 7,
                }}
                label={t('adminRoutes.gate.shadow_start')}
                anchor="start-shadow"
                reason={shadowStartValid ? undefined : t('adminRoutes.gate.shadow_invalid')}
                done={t('adminRoutes.gate.shadow_started')}
              />
            </Row>
          ) : null}

          {route.state === 'active' && route.rolls_back_to !== null ? (
            <Row wrap gap={8} align="end">
              <Field label={t('adminRoutes.gate.rollback_reason')}>
                <Input value={rollbackReason} anchor="rollback-reason" onChange={setRollbackReason} />
              </Field>
              <ActButton
                act={rollback}
                input={{ task: task.task, reason: rollbackReason.trim() }}
                label={t('adminRoutes.gate.rollback', { version: route.rolls_back_to })}
                kind="danger"
                anchor="rollback-route"
                reason={rollbackReason.trim() === '' ? t('adminRoutes.pairs.need_note') : undefined}
                done={t('adminRoutes.gate.rollback_done', { version: route.rolls_back_to })}
              />
            </Row>
          ) : null}

          <Row wrap gap={12}>
            <Link
              href={go.to('AdminEvaluations', {
                task: params.task ?? task.task,
              })}
            >
              {t('adminRoutes.gate.open_evaluations')}
            </Link>
          </Row>
        </Stack>
      </Stack>
    </Card>
  );
}

export function RouteEditorCard({
  task,
  version,
  isInvalidTask,
}: {
  task: string | null;
  version: number | null;
  isInvalidTask: boolean;
}) {
  const { t } = useWords();
  const read = useRead(
    'model.route_get',
    task === null || isInvalidTask
      ? null
      : {
          task: task as RouteDetail['task']['task'],
          ...(version === null ? {} : { version }),
        },
    { events: [] },
  );

  if (isInvalidTask && task !== null) {
    return (
      <Card level={2} title={t('adminRoutes.editor.title', { task })} anchor="route-editor">
        <Note state="foul">{t('adminRoutes.editor.missing_task', { task })}</Note>
      </Card>
    );
  }

  if (task === null) {
    return (
      <Card level={2} title={t('adminRoutes.nav.routes')} anchor="route-editor">
        <Text tone="dim">{t('adminRoutes.editor.pick_task')}</Text>
      </Card>
    );
  }

  return <Reading read={read}>{(data) => <RouteEditorBody data={data} />}</Reading>;
}
