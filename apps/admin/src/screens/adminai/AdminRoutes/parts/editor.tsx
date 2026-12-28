/** Section 02: Route editor, task settings, promotion, rollback, and shadow controls. Chapter 18b section 5.9. */
import type { ModelProviderKey } from '@superseo/api-contract/manifest/providers';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useReaches } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Chip,
  type Column,
  Facts,
  Field,
  IconButton,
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
import { useEffect, useRef, useState } from 'react';
import {
  type Effort,
  errorKinds,
  fallbackWords,
  isKnownProvider,
  knownProviders,
  knownTiers,
  type ModelTier,
  needWords,
  providerDisplayName,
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

const { useRead, useAct, useForm, useParams, useGo } = screenHooks('AdminRoutes');

interface DraftPair {
  readonly key: string;
  readonly originPlace: number | null;
  readonly provider: string;
  readonly providerName: string;
  readonly tier: ModelTier | null;
  readonly model: string | null;
  readonly effort: Effort | '';
  readonly max_output_tokens: string;
}

interface DraftRule {
  readonly key: string;
  readonly input_tokens_from: string;
  readonly input_tokens_below: string;
  readonly has_images: 'any' | 'yes' | 'no';
  readonly languages: string;
  readonly plans: string;
  readonly budget_left_below: string;
  readonly attempt_from: string;
  readonly pair: string;
}

const isPositiveInt = (raw: string): boolean => /^\d+$/.test(raw) && Number.parseInt(raw, 10) > 0;
const isNonNegInt = (raw: string): boolean => /^\d+$/.test(raw) && Number.parseInt(raw, 10) >= 0;
const isShareValue = (raw: string): boolean => {
  if (!/^\d+(\.\d+)?$/.test(raw)) return false;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n >= 0 && n <= 1;
};

const toDraftPairs = (data: RouteDetail): DraftPair[] =>
  data.route.pairs.map((pair) => ({
    key: `origin-${pair.place}-${pair.provider}-${pair.model}`,
    originPlace: pair.place,
    provider: pair.provider,
    providerName: pair.provider_name,
    tier: pair.tier,
    model: pair.tier === null ? pair.model : null,
    effort: pair.settings.effort ?? '',
    max_output_tokens:
      pair.settings.max_output_tokens === null ? '' : String(pair.settings.max_output_tokens),
  }));

const toDraftRules = (data: RouteDetail): DraftRule[] =>
  data.route.rules.map((rule, idx) => ({
    key: `origin-rule-${idx}`,
    input_tokens_from: rule.when.input_tokens_from === undefined ? '' : String(rule.when.input_tokens_from),
    input_tokens_below:
      rule.when.input_tokens_below === undefined ? '' : String(rule.when.input_tokens_below),
    has_images: rule.when.has_images === undefined ? 'any' : rule.when.has_images ? 'yes' : 'no',
    languages: rule.when.languages === undefined ? '' : rule.when.languages.join(', '),
    plans: rule.when.plans === undefined ? '' : rule.when.plans.join(', '),
    budget_left_below: rule.when.budget_left_below === undefined ? '' : String(rule.when.budget_left_below),
    attempt_from: rule.when.attempt_from === undefined ? '' : String(rule.when.attempt_from),
    pair: String(rule.pair),
  }));

const serializePairs = (pairs: readonly DraftPair[]): string =>
  JSON.stringify(
    pairs.map((p) => ({
      provider: p.provider,
      tier: p.tier,
      model: p.model,
      effort: p.effort,
      max_output_tokens: p.max_output_tokens,
    })),
  );

const serializeRules = (rules: readonly DraftRule[]): string =>
  JSON.stringify(
    rules.map((r) => ({
      input_tokens_from: r.input_tokens_from,
      input_tokens_below: r.input_tokens_below,
      has_images: r.has_images,
      languages: r.languages,
      plans: r.plans,
      budget_left_below: r.budget_left_below,
      attempt_from: r.attempt_from,
      pair: r.pair,
    })),
  );

function RouteEditorBody({ data }: { data: RouteDetail }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const isOwner = useReaches('owner');
  const [params, setParams] = useParams();
  const go = useGo();
  const { task, route, numbers, promotion, shadow, problems } = data;

  const nextKeyRef = useRef(0);
  const nextKey = (prefix: string) => {
    nextKeyRef.current += 1;
    return `${prefix}-${nextKeyRef.current}`;
  };

  const [kind, setKind] = useState<RouteKind>(route.kind);
  const [pairs, setPairs] = useState<DraftPair[]>(() => toDraftPairs(data));
  const [rules, setRules] = useState<DraftRule[]>(() => toDraftRules(data));
  const [ruleResetWarn, setRuleResetWarn] = useState(false);
  const [draftNote, setDraftNote] = useState('');
  const [newProvider, setNewProvider] = useState<string>(knownProviders[0].key);
  const [newTier, setNewTier] = useState<ModelTier>('balanced');

  const [overrideReason, setOverrideReason] = useState('');
  const [rollbackReason, setRollbackReason] = useState('');
  const [shadowShare, setShadowShare] = useState('0.2');
  const [shadowCeiling, setShadowCeiling] = useState('5000000');
  const [shadowDays, setShadowDays] = useState('7');

  const versionKey = `${task.task}:${route.version}`;
  const [heldKey, setHeldKey] = useState(versionKey);
  if (heldKey !== versionKey) {
    setHeldKey(versionKey);
    setKind(route.kind);
    setPairs(toDraftPairs(data));
    setRules(toDraftRules(data));
    setRuleResetWarn(false);
    setDraftNote('');
    setOverrideReason('');
    setRollbackReason('');
  }

  const taskForm = useForm('model.task_update', {
    record: versionKey,
    initial: {
      task: task.task,
      deadline_ms: route.deadline_ms,
      retries: route.retries,
      note: '',
    },
    source: {
      deadline_ms: route.deadline_ms,
      retries: route.retries,
    },
    sourceBy: route.changed_by ?? undefined,
    refresh: refreshRoutes,
  });

  const deadlineField = taskForm.field('deadline_ms');
  const retriesField = taskForm.field('retries');
  const taskNoteField = taskForm.field('note');

  const [deadlineText, setDeadlineText] = useState(String(route.deadline_ms));
  const [retriesText, setRetriesText] = useState(String(route.retries));
  const [syncedDeadline, setSyncedDeadline] = useState<number | undefined>(route.deadline_ms);
  const [syncedRetries, setSyncedRetries] = useState<number | undefined>(route.retries);
  if (deadlineField.value !== syncedDeadline) {
    setSyncedDeadline(deadlineField.value);
    if (deadlineField.value !== undefined && Number(deadlineText.trim()) !== deadlineField.value) {
      setDeadlineText(String(deadlineField.value));
    }
  }
  if (retriesField.value !== syncedRetries) {
    setSyncedRetries(retriesField.value);
    if (retriesField.value !== undefined && Number(retriesText.trim()) !== retriesField.value) {
      setRetriesText(String(retriesField.value));
    }
  }

  const basePairs = toDraftPairs(data);
  const baseRules = toDraftRules(data);
  const isPairsDirty =
    kind !== route.kind ||
    draftNote.trim() !== '' ||
    serializePairs(pairs) !== serializePairs(basePairs) ||
    serializeRules(rules) !== serializeRules(baseRules);

  // Hold agents back while the route editor has unsaved edits (18b section 5.9).
  useHold('dirty', isPairsDirty || taskForm.isDirty);

  const saveDraft = useAct('model.route_draft_save', { refresh: refreshRoutes });
  const promote = useAct('model.route_set', { refresh: refreshRoutes });
  const rollback = useAct('model.route_rollback', { refresh: refreshRoutes });
  const startShadow = useAct('model.shadow_start', {
    refresh: refreshRoutes,
    onDone: (created) => {
      go('AdminEvaluations', { task: created.task, shadow: created.id });
    },
  });

  const shadowRead = useRead(
    'model.shadow_get',
    shadow === null ? null : { shadow_run_id: shadow.id, requests: 20 },
    { events: [] },
  );

  const closeSaveDraft = saveDraft.close;
  const clearSavedDraft = () => {
    if (saveDraft.now.state === 'ok') closeSaveDraft();
  };
  const prevTaskRef = useRef(task.task);
  useEffect(() => {
    if (prevTaskRef.current !== task.task) {
      prevTaskRef.current = task.task;
      closeSaveDraft();
    }
  }, [task.task, closeSaveDraft]);

  useEffect(() => {
    if (saveDraft.now.state === 'ok') {
      setDraftNote('');
      setRuleResetWarn(false);
    }
  }, [saveDraft.now.state]);

  const distinctProviders = new Set(pairs.map((p) => p.provider));
  const isSecondReaderOneProvider = task.task === 'reviewer.second' && distinctProviders.size < 2;

  const firstDraftPair = pairs[0];
  const firstPairLive =
    firstDraftPair === undefined || firstDraftPair.originPlace === null
      ? undefined
      : route.pairs.find((p) => p.place === firstDraftPair.originPlace);
  const firstPairMissing = firstPairLive?.missing ?? [];
  const hasFirstPairMissing = firstPairMissing.length > 0;

  const unknownProviderPair = pairs.find((p) => !isKnownProvider(p.provider));

  const invalidMaxOutIndex = pairs.findIndex((p) => {
    const raw = p.max_output_tokens.trim();
    return raw !== '' && !isPositiveInt(raw);
  });

  const builtPairs: {
    provider: ModelProviderKey;
    tier?: ModelTier;
    model?: string;
    settings: { effort: Effort | null; max_output_tokens: number | null };
  }[] = [];
  for (const p of pairs) {
    if (!isKnownProvider(p.provider)) continue;
    const rawMax = p.max_output_tokens.trim();
    const maxOut = rawMax === '' ? null : isPositiveInt(rawMax) ? Number.parseInt(rawMax, 10) : null;
    const settings = {
      effort: p.effort === '' ? null : p.effort,
      max_output_tokens: maxOut,
    };
    if (p.tier === null && p.model !== null) {
      builtPairs.push({ provider: p.provider, model: p.model, settings });
    } else {
      builtPairs.push({ provider: p.provider, tier: p.tier ?? 'balanced', settings });
    }
  }

  let rulesInvalid = false;
  const builtRules: RouteRule[] = rules.flatMap((r) => {
    const when: {
      input_tokens_from?: number;
      input_tokens_below?: number;
      has_images?: boolean;
      languages?: string[];
      plans?: string[];
      budget_left_below?: number;
      attempt_from?: number;
    } = {};

    const fromRaw = r.input_tokens_from.trim();
    if (fromRaw !== '') {
      if (!isNonNegInt(fromRaw)) rulesInvalid = true;
      else when.input_tokens_from = Number.parseInt(fromRaw, 10);
    }

    const belowRaw = r.input_tokens_below.trim();
    if (belowRaw !== '') {
      if (!isPositiveInt(belowRaw)) rulesInvalid = true;
      else when.input_tokens_below = Number.parseInt(belowRaw, 10);
    }

    if (r.has_images === 'yes') when.has_images = true;
    else if (r.has_images === 'no') when.has_images = false;

    const langs = r.languages
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (r.languages.trim() !== '' && langs.length === 0) rulesInvalid = true;
    if (langs.length > 0) when.languages = langs;

    const plans = r.plans
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 1);
    if (plans.length > 0) when.plans = plans;

    const budgetRaw = r.budget_left_below.trim();
    if (budgetRaw !== '') {
      if (!isShareValue(budgetRaw)) rulesInvalid = true;
      else when.budget_left_below = Number.parseFloat(budgetRaw);
    }

    const attemptRaw = r.attempt_from.trim();
    if (attemptRaw !== '') {
      if (!isPositiveInt(attemptRaw)) rulesInvalid = true;
      else when.attempt_from = Number.parseInt(attemptRaw, 10);
    }

    const pairIdx = Number.parseInt(r.pair, 10);
    if (!Number.isFinite(pairIdx) || pairIdx < 0 || pairIdx >= pairs.length) {
      rulesInvalid = true;
    }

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
      : unknownProviderPair !== undefined
        ? t('adminRoutes.pairs.unknown_provider', { provider: unknownProviderPair.provider })
        : hasFirstPairMissing
          ? t('adminRoutes.pairs.need_first_pair_cover')
          : isSecondReaderOneProvider
            ? t('adminRoutes.pairs.need_two_providers')
            : invalidMaxOutIndex !== -1
              ? t('adminRoutes.pairs.invalid_max_out')
              : kind === 'rule' && rulesInvalid
                ? t('adminRoutes.rules.invalid')
                : draftNote.trim().length === 0
                  ? t('adminRoutes.pairs.need_note')
                  : undefined;

  const deadlineNum = deadlineField.value ?? route.deadline_ms;
  const retriesNum = retriesField.value ?? route.retries;
  const taskUpdateValid =
    isPositiveInt(deadlineText.trim()) &&
    Number.isInteger(deadlineNum) &&
    deadlineNum >= 100 &&
    deadlineNum <= 600_000 &&
    isNonNegInt(retriesText.trim()) &&
    Number.isInteger(retriesNum) &&
    retriesNum >= 0 &&
    retriesNum <= 5 &&
    (taskNoteField.value ?? '').trim().length > 0;

  const shareNum = Number.parseFloat(shadowShare);
  const ceilingNum = Number.parseInt(shadowCeiling, 10);
  const daysNum = Number.parseInt(shadowDays, 10);
  const shadowStartValid =
    /^\d+(\.\d+)?$/.test(shadowShare.trim()) &&
    Number.isFinite(shareNum) &&
    shareNum >= 0.001 &&
    shareNum <= 1 &&
    isPositiveInt(shadowCeiling.trim()) &&
    isPositiveInt(shadowDays.trim()) &&
    daysNum >= 1 &&
    daysNum <= 7;

  const providerOptionsMap = new Map<string, string>();
  for (const p of knownProviders) providerOptionsMap.set(p.key, p.name);
  for (const p of data.route.pairs) {
    if (!providerOptionsMap.has(p.provider)) {
      providerOptionsMap.set(p.provider, p.provider_name || p.provider);
    }
  }
  const providerOptions = [...providerOptionsMap.entries()].map(([value, label]) => ({ value, label }));

  const swapPair = (fromIdx: number, toIdx: number) => {
    clearSavedDraft();
    setPairs((all) => {
      if (toIdx < 0 || toIdx >= all.length) return all;
      const copy = [...all];
      const a = copy[fromIdx];
      const b = copy[toIdx];
      if (a !== undefined && b !== undefined) {
        copy[fromIdx] = b;
        copy[toIdx] = a;
      }
      return copy;
    });
    setRules((all) =>
      all.map((r) => {
        const p = Number.parseInt(r.pair, 10);
        if (p === fromIdx) return { ...r, pair: String(toIdx) };
        if (p === toIdx) return { ...r, pair: String(fromIdx) };
        return r;
      }),
    );
  };

  const removePairAt = (index: number) => {
    clearSavedDraft();
    const referenced = rules.some((r) => Number.parseInt(r.pair, 10) === index);
    setPairs((all) => all.filter((_, i) => i !== index));
    setRules((all) =>
      all.map((r) => {
        const p = Number.parseInt(r.pair, 10);
        if (p === index) return { ...r, pair: '0' };
        if (Number.isFinite(p) && p > index) return { ...r, pair: String(p - 1) };
        return r;
      }),
    );
    if (referenced) setRuleResetWarn(true);
  };

  const pairRows = pairs.map((draft, index) => ({
    draft,
    index,
    live: draft.originPlace === null ? undefined : route.pairs.find((p) => p.place === draft.originPlace),
    num: draft.originPlace === null ? undefined : numbers.find((n) => n.place === draft.originPlace),
  }));

  const pairColumns: readonly Column<(typeof pairRows)[number]>[] = [
    {
      key: 'order',
      head: t('adminRoutes.pairs.col_order'),
      share: 0.45,
      cell: ({ index }) => (
        <Text face="mono" weight={600}>
          {String(index + 1)}
        </Text>
      ),
    },
    {
      key: 'pair',
      head: t('adminRoutes.pairs.col_pair'),
      share: 1.7,
      cell: ({ draft, live }) => {
        const providerLabel = live?.provider_name ?? draft.providerName;
        const modelLabel =
          draft.tier === null ? (draft.model ?? live?.model ?? '') : t(tierWords[draft.tier]);
        return (
          <Stack gap={4}>
            <Tag>{`${providerLabel} · ${modelLabel}`}</Tag>
            {live?.skipped == null ? null : <Chip state="watch">{t(skipWords[live.skipped])}</Chip>}
            {live !== undefined && live.missing.length > 0 ? (
              <Text size="tiny" tone="foul">
                {live.missing.map((m) => t(needWords[m])).join(', ')}
              </Text>
            ) : null}
          </Stack>
        );
      },
    },
    {
      key: 'effort',
      head: t('adminRoutes.pairs.col_effort'),
      share: 1.25,
      cell: ({ draft, index }) => (
        <Select
          label={t('adminRoutes.pairs.effort_aria', { n: index + 1 })}
          closeLabel={t('adminRoutes.compare.close')}
          value={draft.effort}
          onChange={(next) => {
            clearSavedDraft();
            setPairs((all) =>
              all.map((one, i) => (i === index ? { ...one, effort: next as Effort | '' } : one)),
            );
          }}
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
      share: 1.1,
      cell: ({ draft, index }) => {
        const raw = draft.max_output_tokens.trim();
        const isBad = raw !== '' && !isPositiveInt(raw);
        return (
          <Field
            label={t('adminRoutes.pairs.max_out_aria', { n: index + 1 })}
            error={isBad ? t('adminRoutes.pairs.invalid_max_out') : undefined}
          >
            <Input
              value={draft.max_output_tokens}
              anchor={`pair-max-out-${index}`}
              onChange={(next) => {
                clearSavedDraft();
                setPairs((all) =>
                  all.map((one, i) => (i === index ? { ...one, max_output_tokens: next } : one)),
                );
              }}
            />
          </Field>
        );
      },
    },
    {
      key: 'share',
      head: t('adminRoutes.pairs.col_share'),
      share: 0.7,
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
      share: 0.7,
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
      share: 0.8,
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
      share: 1.05,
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
      share: 1.05,
      cell: ({ index }) => (
        <Row gap={4}>
          <IconButton
            size="small"
            kind="ghost"
            icon="arrowup"
            label={t('adminRoutes.pairs.move_up', { n: index + 1 })}
            disabled={index === 0}
            onPress={() => swapPair(index, index - 1)}
          />
          <IconButton
            size="small"
            kind="ghost"
            icon="arrowdown"
            label={t('adminRoutes.pairs.move_down', { n: index + 1 })}
            disabled={index === pairs.length - 1}
            onPress={() => swapPair(index, index + 1)}
          />
          <IconButton
            size="small"
            kind="ghost"
            icon="trash"
            label={t('adminRoutes.pairs.remove', { n: index + 1 })}
            disabled={pairs.length <= 1}
            onPress={() => removePairAt(index)}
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
    ...(route.state === 'earlier' &&
    route.version !== data.active_version &&
    !data.drafts.includes(route.version)
      ? [
          {
            value: String(route.version),
            label: t('adminRoutes.state.earlier', { version: route.version }),
          },
        ]
      : []),
  ];

  const promoteBlocked = promotion !== null && !promotion.is_met;
  const overrideAllowed = promotion?.missing.every((m) => m.can_be_overridden) === true;
  const canOverride = isOwner && overrideAllowed && overrideReason.trim().length > 0;
  const ownerReason = words('refused.role', { role: words.role('owner') });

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
          <Note state="foul" anchor="first-pair-missing">
            {t('adminRoutes.editor.first_pair_missing', {
              missing: firstPairMissing.map((m) => t(needWords[m])).join(', '),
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
                    term: t('adminRoutes.editor.provider_rule_label'),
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
            onChange={(next) => {
              clearSavedDraft();
              setKind(next);
            }}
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
          minWidth={1040}
        />

        <Row wrap gap={8} align="end">
          <Field label={t('adminRoutes.pairs.provider_label')}>
            <Select
              label={t('adminRoutes.pairs.provider_label')}
              closeLabel={t('adminRoutes.compare.close')}
              value={newProvider}
              anchor="add-pair-provider"
              onChange={(v) => setNewProvider(v)}
              options={providerOptions}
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
            onPress={() => {
              clearSavedDraft();
              setPairs((all) => [
                ...all,
                {
                  key: nextKey('added-pair'),
                  originPlace: null,
                  provider: newProvider,
                  providerName: providerDisplayName(newProvider, providerOptionsMap.get(newProvider)),
                  tier: newTier,
                  model: null,
                  effort: '',
                  max_output_tokens: '',
                },
              ]);
            }}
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
            {ruleResetWarn ? (
              <Note state="watch" anchor="rule-pair-reset-warn">
                {t('adminRoutes.rules.pair_removed_warning')}
              </Note>
            ) : null}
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
                      anchor={`rule-min-tokens-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) =>
                          all.map((one, i) => (i === idx ? { ...one, input_tokens_from: v } : one)),
                        );
                      }}
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.max_tokens')}>
                    <Input
                      value={rule.input_tokens_below}
                      anchor={`rule-max-tokens-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) =>
                          all.map((one, i) => (i === idx ? { ...one, input_tokens_below: v } : one)),
                        );
                      }}
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.has_images')}>
                    <Select
                      label={t('adminRoutes.rules.has_images')}
                      closeLabel={t('adminRoutes.compare.close')}
                      value={rule.has_images}
                      anchor={`rule-has-images-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) =>
                          all.map((one, i) =>
                            i === idx ? { ...one, has_images: v as 'any' | 'yes' | 'no' } : one,
                          ),
                        );
                      }}
                      options={[
                        { value: 'any', label: t('adminRoutes.rules.images_any') },
                        { value: 'yes', label: t('adminRoutes.rules.images_yes') },
                        { value: 'no', label: t('adminRoutes.rules.images_no') },
                      ]}
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.languages')}>
                    <Input
                      value={rule.languages}
                      anchor={`rule-languages-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) => all.map((one, i) => (i === idx ? { ...one, languages: v } : one)));
                      }}
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.plans')}>
                    <Input
                      value={rule.plans}
                      anchor={`rule-plans-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) => all.map((one, i) => (i === idx ? { ...one, plans: v } : one)));
                      }}
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.budget_left_below')}>
                    <Input
                      value={rule.budget_left_below}
                      anchor={`rule-budget-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) =>
                          all.map((one, i) => (i === idx ? { ...one, budget_left_below: v } : one)),
                        );
                      }}
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.attempt_from')}>
                    <Input
                      value={rule.attempt_from}
                      anchor={`rule-attempt-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) =>
                          all.map((one, i) => (i === idx ? { ...one, attempt_from: v } : one)),
                        );
                      }}
                    />
                  </Field>
                  <Field label={t('adminRoutes.rules.target_pair')}>
                    <Select
                      label={t('adminRoutes.rules.target_pair')}
                      closeLabel={t('adminRoutes.compare.close')}
                      value={rule.pair}
                      anchor={`rule-target-pair-${idx}`}
                      onChange={(v) => {
                        clearSavedDraft();
                        setRules((all) => all.map((one, i) => (i === idx ? { ...one, pair: v } : one)));
                      }}
                      options={pairs.map((_, pIdx) => ({ value: String(pIdx), label: String(pIdx + 1) }))}
                    />
                  </Field>
                  <Button
                    size="small"
                    kind="ghost"
                    label={t('adminRoutes.rules.remove', { n: idx + 1 })}
                    onPress={() => {
                      clearSavedDraft();
                      setRules((all) => all.filter((_, i) => i !== idx));
                    }}
                  />
                </Row>
              ))
            )}
            <Row>
              <Button
                size="small"
                label={t('adminRoutes.rules.add')}
                onPress={() => {
                  clearSavedDraft();
                  setRules((all) => [
                    ...all,
                    {
                      key: nextKey('added-rule'),
                      input_tokens_from: '1000',
                      input_tokens_below: '',
                      has_images: 'any',
                      languages: '',
                      plans: '',
                      budget_left_below: '',
                      attempt_from: '',
                      pair: '0',
                    },
                  ]);
                }}
              />
            </Row>
          </Stack>
        ) : null}

        <Stack gap={8}>
          <Field label={t('adminRoutes.pairs.draft_note')}>
            <Input
              value={draftNote}
              anchor="draft-note"
              placeholder={t('adminRoutes.pairs.draft_note_placeholder')}
              onChange={(v) => {
                clearSavedDraft();
                setDraftNote(v);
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
              elsewhere
            />
            {isPairsDirty ? (
              <Button
                label={t('adminRoutes.pairs.reset')}
                kind="ghost"
                onPress={() => {
                  clearSavedDraft();
                  setKind(route.kind);
                  setPairs(toDraftPairs(data));
                  setRules(toDraftRules(data));
                  setRuleResetWarn(false);
                  setDraftNote('');
                }}
              />
            ) : null}
          </Row>
          <ActAnswer
            act={saveDraft}
            label={t('adminRoutes.pairs.save_draft')}
            done={
              saveDraft.now.state === 'ok'
                ? t('adminRoutes.pairs.save_draft_done', { version: saveDraft.now.data.version })
                : undefined
            }
          />
        </Stack>

        <Stack gap={8}>
          <Text size="small" weight={600}>
            {t('adminRoutes.settings.title')}
          </Text>
          <ChangedNote
            changed={taskForm.changed}
            labels={{
              deadline_ms: t('adminRoutes.settings.deadline'),
              retries: t('adminRoutes.settings.retries'),
            }}
          />
          <Row wrap gap={8} align="end">
            <Field label={t('adminRoutes.settings.deadline')} error={deadlineField.error}>
              <Input
                value={deadlineText}
                anchor="task-deadline"
                onChange={(v) => {
                  setDeadlineText(v);
                  const trimmed = v.trim();
                  const parsed = trimmed === '' ? undefined : Number(trimmed);
                  setSyncedDeadline(parsed);
                  deadlineField.onChange(parsed);
                }}
              />
            </Field>
            <Field label={t('adminRoutes.settings.retries')} error={retriesField.error}>
              <Input
                value={retriesText}
                anchor="task-retries"
                onChange={(v) => {
                  setRetriesText(v);
                  const trimmed = v.trim();
                  const parsed = trimmed === '' ? undefined : Number(trimmed);
                  setSyncedRetries(parsed);
                  retriesField.onChange(parsed);
                }}
              />
            </Field>
            <Field label={t('adminRoutes.settings.note')} error={taskNoteField.error}>
              <Input
                value={taskNoteField.value ?? ''}
                anchor="task-note"
                onChange={(v) => taskNoteField.onChange(v)}
              />
            </Field>
            <ActButton
              form={taskForm}
              label={t('adminRoutes.settings.save')}
              anchor="save-task-settings"
              reason={taskUpdateValid ? undefined : t('adminRoutes.settings.invalid')}
              done={
                taskForm.act.now.state === 'ok'
                  ? t('adminRoutes.settings.done', { version: taskForm.act.now.data.version })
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
            items={errorKinds.map(([key, labelWord, bodyWord]) => ({
              key,
              term: t(labelWord),
              value: t(bodyWord),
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
              title={
                shadow.candidate_version === null
                  ? t('adminRoutes.gate.shadow_live_other')
                  : t('adminRoutes.gate.shadow_live', { version: shadow.candidate_version })
              }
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
              <Field
                label={t('adminRoutes.gate.override_label')}
                hint={isOwner ? t('adminRoutes.gate.override_hint') : ownerReason}
              >
                <Input
                  value={overrideReason}
                  anchor="override-reason"
                  disabled={!isOwner}
                  onChange={setOverrideReason}
                />
              </Field>
              <ActButton
                act={promote}
                input={{
                  task: task.task,
                  version: route.version,
                  ...(isOwner && overrideReason.trim() !== ''
                    ? { override_reason: overrideReason.trim() }
                    : {}),
                }}
                label={t('adminRoutes.gate.promote', { version: route.version })}
                kind="ink"
                anchor="promote-route"
                reason={
                  promoteBlocked && !canOverride
                    ? !isOwner && overrideAllowed
                      ? ownerReason
                      : t('adminRoutes.gate.not_met')
                    : undefined
                }
                done={t('adminRoutes.gate.promote_done', { version: route.version })}
              />
            </Row>
          ) : null}

          {route.state === 'draft' && shadow === null ? (
            <Row wrap gap={8} align="end">
              <Field label={t('adminRoutes.gate.shadow_share')}>
                <Input value={shadowShare} anchor="shadow-share" onChange={setShadowShare} />
              </Field>
              <Field label={t('adminRoutes.gate.shadow_ceiling')}>
                <Input value={shadowCeiling} anchor="shadow-ceiling" onChange={setShadowCeiling} />
              </Field>
              <Field label={t('adminRoutes.gate.shadow_days')}>
                <Input value={shadowDays} anchor="shadow-days" onChange={setShadowDays} />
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
