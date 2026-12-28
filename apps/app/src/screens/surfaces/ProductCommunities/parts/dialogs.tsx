/** Dialogs for managing a place tie, listening terms, admin override, report, request and standing proposal. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import { Button, Checkbox, Field, Input, Modal, Row, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { tieStateWords } from './shared.tsx';

const { useRead, useForm, useGo } = screenHooks('ProductCommunities');

export type VenueRow = DataOf<'main', 'venue.list'>['items'][number];
export type AccountRow = DataOf<'main', 'account.list'>['items'][number];

export function TieDialog({
  productId,
  venue,
  accounts,
  onClose,
}: {
  productId: string;
  venue: VenueRow;
  accounts: readonly AccountRow[];
  onClose: () => void;
}) {
  const { t } = useWords();
  useHold('dialog', true);
  const current = venue.ties.find((tie) => tie.product_id === productId);
  const form = useForm('venue.product_set', {
    initial: {
      product_id: productId,
      venue_id: venue.id,
      state: current?.state ?? 'watching',
      account_id: current?.account?.id ?? null,
      state_reason: current?.state_reason ?? '',
    },
    source:
      current === undefined
        ? undefined
        : {
            state: current.state,
            account_id: current.account?.id ?? null,
            state_reason: current.state_reason ?? '',
          },
    refresh: ['venue.list', 'product.diagram_get'],
    onDone: onClose,
  });

  const state = form.field('state');
  const accountId = form.field('account_id');
  const reason = form.field('state_reason');
  const stateVal = state.value ?? 'watching';
  const accountVal = accountId.value ?? null;
  const reasonVal = reason.value ?? '';
  const needsReason = stateVal === 'closed' && reasonVal.trim().length < 3;

  return (
    <Modal
      open
      title={t('productCommunities.tie.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            state: t('productCommunities.tie.state'),
            account_id: t('productCommunities.tie.account'),
            state_reason: t('productCommunities.tie.reason'),
          }}
        />
        <Field label={t('productCommunities.tie.state')} error={state.error}>
          <Select
            value={stateVal}
            onChange={(next) => state.onChange(next as typeof stateVal)}
            options={(['watching', 'active', 'paused', 'closed'] as const).map((v) => ({
              value: v,
              label: t(tieStateWords[v]),
            }))}
            closeLabel={t('productCommunities.action.close')}
            anchor="tie-state"
          />
        </Field>
        <Field label={t('productCommunities.tie.account')} error={accountId.error}>
          <Select
            value={accountVal ?? 'none'}
            onChange={(next) => accountId.onChange(next === 'none' ? null : next)}
            options={[
              { value: 'none', label: t('productCommunities.tie.no_account') },
              ...accounts.map((acc) => ({ value: acc.id, label: `${acc.handle} (${acc.place.name})` })),
            ]}
            closeLabel={t('productCommunities.action.close')}
            anchor="tie-account"
          />
        </Field>
        <Field
          label={t('productCommunities.tie.reason')}
          error={needsReason ? t('productCommunities.tie.error_reason') : reason.error}
        >
          <Textarea value={reasonVal} onChange={reason.onChange} rows={3} anchor="tie-reason" />
        </Field>
        <ActAnswer
          act={form.act}
          label={t('productCommunities.action.save')}
          done={t('productCommunities.tie.saved')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productCommunities.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="tie-cancel"
          />
          <ActButton
            act={form.act}
            input={{
              product_id: productId,
              venue_id: venue.id,
              state: stateVal,
              account_id: accountVal,
              ...(reasonVal.trim().length >= 3 ? { state_reason: reasonVal.trim() } : {}),
            }}
            label={t('productCommunities.action.save')}
            kind="ink"
            disabled={needsReason}
            anchor="tie-save"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function ListenDialog({
  productId,
  venue,
  onClose,
}: {
  productId: string;
  venue: VenueRow;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  useHold('dialog', true);
  const listen = useRead(
    'venue.listen_get',
    { product_id: productId, venue_id: venue.id },
    { events: ['venue.*'] },
  );
  const serverQueries =
    listen.state === 'ready'
      ? listen.data.queries.map((q) => ({ query: q.query, language: q.language, state: q.state }))
      : undefined;
  const form = useForm('venue.listen_set', {
    initial: {
      product_id: productId,
      venue_id: venue.id,
      queries: serverQueries ?? [],
    },
    source: serverQueries === undefined ? undefined : { queries: serverQueries },
    refresh: ['venue.listen_get', 'venue.list', 'venue.opportunity_list'],
    onDone: onClose,
  });
  const [term, setTerm] = useState('');
  const [lang, setLang] = useState('en');

  const queriesField = form.field('queries');
  const queries = queriesField.value ?? [];

  return (
    <Modal
      open
      title={t('productCommunities.listen.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Reading read={listen}>
        {(listenData) => (
          <Stack gap={12}>
            <ChangedNote changed={form.changed} labels={{ queries: t('productCommunities.listen.query') }} />
            {listenData.sources.length > 0 ? (
              <Stack gap={4}>
                <Text size="small" weight={600}>
                  {t('productCommunities.listen.sources')}
                </Text>
                {listenData.sources.map((src) => (
                  <Row
                    key={`${src.provider}:${src.kind}:${src.connection_id ?? src.account?.id ?? src.name}`}
                    wrap
                    gap={8}
                    align="center"
                  >
                    <Text size="small">{src.name}</Text>
                    <Text size="small" tone="dim">
                      {src.state}
                    </Text>
                    {src.last_ok_at !== null ? (
                      <Text size="small" face="mono" tone="faint">
                        {format.dateTime(src.last_ok_at)}
                      </Text>
                    ) : null}
                  </Row>
                ))}
              </Stack>
            ) : null}
            {listenData.paid_reads !== null ? (
              <Text size="small" tone={listenData.paid_reads.is_spent ? 'foul' : 'dim'}>
                {t('productCommunities.listen.paid_reads', {
                  month: listenData.paid_reads.month,
                  cost: format.money(listenData.paid_reads.cost_micros),
                  budget:
                    listenData.paid_reads.budget_micros !== null
                      ? format.money(listenData.paid_reads.budget_micros)
                      : '—',
                })}
              </Text>
            ) : null}
            {queries.length === 0 ? (
              <Text size="small" tone="dim">
                {t('productCommunities.listen.empty')}
              </Text>
            ) : (
              queries.map((q, idx) => (
                <Row key={`${q.query}-${idx}`} wrap gap={8}>
                  <Text size="small" face="mono">
                    {q.query}
                  </Text>
                  <Text size="small" tone="dim">
                    {q.language}
                  </Text>
                  <Checkbox
                    label={t('productCommunities.listen.active')}
                    checked={q.state === 'active'}
                    onChange={(checked) =>
                      queriesField.onChange(
                        queries.map((one, i) =>
                          i === idx ? { ...one, state: checked ? 'active' : 'paused' } : one,
                        ),
                      )
                    }
                    anchor={`listen-active-${idx}`}
                  />
                  <Button
                    label={t('productCommunities.action.remove_term')}
                    size="small"
                    kind="ghost"
                    onPress={() => queriesField.onChange(queries.filter((_, i) => i !== idx))}
                    anchor={`listen-remove-${idx}`}
                  />
                </Row>
              ))
            )}
            <Row wrap gap={8} align="end">
              <Field label={t('productCommunities.listen.query')}>
                <Input value={term} onChange={setTerm} anchor="listen-new-term" />
              </Field>
              <Field label={t('productCommunities.listen.language')}>
                <Input value={lang} onChange={setLang} maxLength={2} anchor="listen-new-lang" />
              </Field>
              <Button
                label={t('productCommunities.action.add_term')}
                size="small"
                onPress={() => {
                  if (term.trim().length < 2) return;
                  queriesField.onChange([
                    ...queries,
                    { query: term.trim(), language: lang.trim().toLowerCase() || 'en', state: 'active' },
                  ]);
                  setTerm('');
                }}
                disabled={term.trim().length < 2}
                anchor="listen-add-btn"
              />
            </Row>
            <ActAnswer
              act={form.act}
              label={t('productCommunities.action.save')}
              done={t('productCommunities.listen.saved')}
            />
            <Row justify="end" gap={8}>
              <Button
                label={t('productCommunities.action.close')}
                kind="ghost"
                onPress={onClose}
                anchor="listen-cancel"
              />
              <ActButton
                act={form.act}
                input={{ product_id: productId, venue_id: venue.id, queries }}
                label={t('productCommunities.action.save')}
                kind="ink"
                anchor="listen-save"
                elsewhere
              />
            </Row>
          </Stack>
        )}
      </Reading>
    </Modal>
  );
}

const parseOptionalPosInt = (raw: string): { value: number | undefined; invalid: boolean } => {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: undefined, invalid: false };
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1) return { value: undefined, invalid: true };
  return { value: n, invalid: false };
};

export function OverrideDialog({ venue, onClose }: { venue: VenueRow; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const initialTier = venue.override?.text_tier ?? 'default';
  const initialPerDay =
    venue.override?.pacing?.account_per_day !== undefined
      ? String(venue.override.pacing.account_per_day)
      : '';
  const initialPerWeek =
    venue.override?.pacing?.account_per_week !== undefined
      ? String(venue.override.pacing.account_per_week)
      : '';
  const initialPaused = venue.override?.paused !== null && venue.override?.paused !== undefined;

  const [tier, setTier] = useState<'default' | 'brief_only' | 'assisted_draft' | 'draft_ok'>(initialTier);
  const [perDay, setPerDay] = useState(initialPerDay);
  const [perWeek, setPerWeek] = useState(initialPerWeek);
  const [paused, setPaused] = useState(initialPaused);

  const form = useForm('venue.override_set', {
    initial: {
      venue_id: venue.id,
      text_tier: venue.override?.text_tier ?? null,
      paused: initialPaused,
    },
    source: {
      text_tier: venue.override?.text_tier ?? null,
      paused: initialPaused,
    },
    refresh: ['venue.list'],
    onDone: onClose,
  });

  const dayParsed = parseOptionalPosInt(perDay);
  const weekParsed = parseOptionalPosInt(perWeek);
  const invalidNumbers = dayParsed.invalid || weekParsed.invalid;

  const tierChanged = tier !== initialTier;
  const pacingChanged = perDay.trim() !== initialPerDay || perWeek.trim() !== initialPerWeek;
  const pausedChanged = paused !== initialPaused;
  const hasChange = tierChanged || pacingChanged || pausedChanged;

  const pacing =
    dayParsed.value !== undefined || weekParsed.value !== undefined
      ? {
          ...(dayParsed.value !== undefined ? { account_per_day: dayParsed.value } : {}),
          ...(weekParsed.value !== undefined ? { account_per_week: weekParsed.value } : {}),
        }
      : null;

  const payload = {
    venue_id: venue.id,
    ...(tierChanged ? { text_tier: tier === 'default' ? null : tier } : {}),
    ...(pacingChanged ? { pacing } : {}),
    ...(pausedChanged ? { paused } : {}),
  };

  return (
    <Modal
      open
      title={t('productCommunities.override.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            text_tier: t('productCommunities.override.tier'),
            paused: t('productCommunities.override.paused'),
          }}
        />
        <Text size="small" tone="dim">
          {t('productCommunities.override.about')}
        </Text>
        <Field label={t('productCommunities.override.tier')}>
          <Select
            value={tier}
            onChange={(next) => {
              const v = next as typeof tier;
              setTier(v);
              form.set({ text_tier: v === 'default' ? null : v });
            }}
            options={[
              { value: 'default', label: t('productCommunities.override.tier_default') },
              { value: 'brief_only', label: t('productCommunities.tier.brief_only') },
              { value: 'assisted_draft', label: t('productCommunities.tier.assisted_draft') },
              { value: 'draft_ok', label: t('productCommunities.tier.draft_ok') },
            ]}
            closeLabel={t('productCommunities.action.close')}
            anchor="override-tier"
          />
        </Field>
        <Field
          label={t('productCommunities.override.per_day')}
          error={dayParsed.invalid ? t('productCommunities.override.error_int') : undefined}
        >
          <Input value={perDay} onChange={setPerDay} anchor="override-per-day" />
        </Field>
        <Field
          label={t('productCommunities.override.per_week')}
          error={weekParsed.invalid ? t('productCommunities.override.error_int') : undefined}
        >
          <Input value={perWeek} onChange={setPerWeek} anchor="override-per-week" />
        </Field>
        <Checkbox
          label={t('productCommunities.override.paused')}
          checked={paused}
          onChange={(checked) => {
            setPaused(checked);
            form.set({ paused: checked });
          }}
          anchor="override-paused"
        />
        <ActAnswer
          act={form.act}
          label={t('productCommunities.action.save')}
          done={t('productCommunities.override.saved')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productCommunities.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="override-cancel"
          />
          <ActButton
            act={form.act}
            input={payload}
            label={t('productCommunities.action.save')}
            kind="ink"
            disabled={invalidNumbers || !hasChange}
            anchor="override-save"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function ReportDialog({ venue, onClose }: { venue: VenueRow; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const form = useForm('venue.report', {
    initial: { venue_id: venue.id, rule: '', url: '' },
    refresh: ['venue.list'],
    onDone: onClose,
  });
  const rule = form.field('rule');
  const url = form.field('url');
  const ruleVal = rule.value ?? '';
  const urlVal = url.value ?? '';
  return (
    <Modal
      open
      title={t('productCommunities.report.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            rule: t('productCommunities.report.rule'),
            url: t('productCommunities.report.url'),
          }}
        />
        <Field label={t('productCommunities.report.rule')} error={rule.error}>
          <Textarea value={ruleVal} onChange={rule.onChange} rows={4} anchor="report-rule" />
        </Field>
        <Field label={t('productCommunities.report.url')} error={url.error}>
          <Input value={urlVal} onChange={url.onChange} anchor="report-url" />
        </Field>
        <ActAnswer
          act={form.act}
          label={t('productCommunities.action.send')}
          done={t('productCommunities.report.sent')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productCommunities.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="report-cancel"
          />
          <ActButton
            act={form.act}
            input={{
              venue_id: venue.id,
              rule: ruleVal.trim(),
              ...(urlVal.trim() === '' ? {} : { url: urlVal.trim() }),
            }}
            label={t('productCommunities.action.send')}
            kind="ink"
            disabled={ruleVal.trim().length < 3}
            anchor="report-send"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function RequestPlaceDialog({ onClose }: { onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const form = useForm('venue.request_add', {
    initial: { name: '', url: '', detail: '' },
    refresh: ['venue.list'],
    onDone: onClose,
  });
  const name = form.field('name');
  const url = form.field('url');
  const detail = form.field('detail');
  const nameVal = name.value ?? '';
  const urlVal = url.value ?? '';
  const detailVal = detail.value ?? '';
  return (
    <Modal
      open
      title={t('productCommunities.request.title')}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <ChangedNote
          changed={form.changed}
          labels={{
            name: t('productCommunities.request.name'),
            url: t('productCommunities.request.url'),
            detail: t('productCommunities.request.detail'),
          }}
        />
        <Field label={t('productCommunities.request.name')} error={name.error}>
          <Input value={nameVal} onChange={name.onChange} anchor="request-name" />
        </Field>
        <Field label={t('productCommunities.request.url')} error={url.error}>
          <Input value={urlVal} onChange={url.onChange} anchor="request-url" />
        </Field>
        <Field label={t('productCommunities.request.detail')} error={detail.error}>
          <Textarea value={detailVal} onChange={detail.onChange} rows={3} anchor="request-detail" />
        </Field>
        <ActAnswer
          act={form.act}
          label={t('productCommunities.action.send')}
          done={t('productCommunities.request.sent')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productCommunities.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="request-cancel"
          />
          <ActButton
            act={form.act}
            input={{
              name: nameVal.trim(),
              ...(urlVal.trim() === '' ? {} : { url: urlVal.trim() }),
              detail: detailVal.trim(),
            }}
            label={t('productCommunities.action.send')}
            kind="ink"
            disabled={nameVal.trim().length < 2}
            anchor="request-send"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}

export function ProposeStandingDialog({
  productId,
  venue,
  onClose,
}: {
  productId: string;
  venue: VenueRow;
  onClose: () => void;
}) {
  const { t } = useWords();
  const go = useGo();
  useHold('dialog', true);
  const [kind, setKind] = useState<'reply_api' | 'post_api' | 'browser_post'>('reply_api');
  const [perDay, setPerDay] = useState('2');
  const [perWeek, setPerWeek] = useState('6');
  const [budgetCents, setBudgetCents] = useState('200');

  const accountId = venue.ties.find((tie) => tie.product_id === productId)?.account?.id ?? null;
  const form = useForm('standing.propose', {
    initial: {
      product_id: productId,
      kind: 'reply_api',
      venue_id: venue.id,
      account_id: accountId,
      route: 'api',
      scope: { text_kinds: ['reply'] },
      caps: { per_day: 2, per_week: 6 },
      budget_cents: 200,
      reason: '',
    },
    refresh: ['standing.list'],
    thenGo: (res) => {
      onClose();
      go('StandingApprovalDetail', { standing: res.standing_approval.id });
    },
  });

  const reason = form.field('reason');
  const reasonVal = reason.value ?? '';

  const perDayNum = Number(perDay);
  const perDayInvalid = perDay.trim() === '' || !Number.isInteger(perDayNum) || perDayNum < 1;
  const perWeekNum = Number(perWeek);
  const perWeekInvalid = perWeek.trim() === '' || !Number.isInteger(perWeekNum) || perWeekNum < 1;
  const budgetNum = Number(budgetCents);
  const budgetInvalid = budgetCents.trim() === '' || !Number.isInteger(budgetNum) || budgetNum < 0;

  return (
    <Modal
      open
      title={t('productCommunities.propose.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productCommunities.propose.kind')}>
          <Select
            value={kind}
            onChange={(next) => {
              const nextKind = next as typeof kind;
              setKind(nextKind);
              form.set({
                kind: nextKind,
                route: nextKind === 'browser_post' ? 'browser' : 'api',
                scope: { text_kinds: [nextKind === 'post_api' ? 'post' : 'reply'] },
              });
            }}
            options={[
              { value: 'reply_api', label: t('productCommunities.standing_kind.reply_api') },
              { value: 'post_api', label: t('productCommunities.standing_kind.post_api') },
              { value: 'browser_post', label: t('productCommunities.standing_kind.browser_post') },
            ]}
            closeLabel={t('productCommunities.action.close')}
            anchor="propose-kind"
          />
        </Field>
        <Field
          label={t('productCommunities.propose.per_day')}
          error={perDayInvalid ? t('productCommunities.propose.error_int') : undefined}
        >
          <Input
            value={perDay}
            onChange={(next) => {
              setPerDay(next);
              const n = Number(next);
              if (Number.isInteger(n) && n >= 1) form.set({ caps: { per_day: n, per_week: perWeekNum } });
            }}
            anchor="propose-per-day"
          />
        </Field>
        <Field
          label={t('productCommunities.propose.per_week')}
          error={perWeekInvalid ? t('productCommunities.propose.error_int') : undefined}
        >
          <Input
            value={perWeek}
            onChange={(next) => {
              setPerWeek(next);
              const n = Number(next);
              if (Number.isInteger(n) && n >= 1) form.set({ caps: { per_day: perDayNum, per_week: n } });
            }}
            anchor="propose-per-week"
          />
        </Field>
        <Field
          label={t('productCommunities.propose.budget')}
          error={budgetInvalid ? t('productCommunities.propose.error_budget') : undefined}
        >
          <Input
            value={budgetCents}
            onChange={(next) => {
              setBudgetCents(next);
              const n = Number(next);
              if (Number.isInteger(n) && n >= 0) form.set({ budget_cents: n });
            }}
            anchor="propose-budget"
          />
        </Field>
        <Field label={t('productCommunities.propose.reason')} error={reason.error}>
          <Textarea value={reasonVal} onChange={reason.onChange} rows={3} anchor="propose-reason" />
        </Field>
        <ActAnswer
          act={form.act}
          label={t('productCommunities.action.propose_standing')}
          done={t('productCommunities.propose.sent')}
        />
        <Row justify="end" gap={8}>
          <Button
            label={t('productCommunities.action.close')}
            kind="ghost"
            onPress={onClose}
            anchor="propose-cancel"
          />
          <ActButton
            form={form}
            label={t('productCommunities.action.propose_standing')}
            kind="ink"
            disabled={reasonVal.trim().length < 3 || perDayInvalid || perWeekInvalid || budgetInvalid}
            anchor="propose-send"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}
