/** Dialogs for managing a place tie, listening terms, admin override, report, request and standing proposal. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Button, Checkbox, Field, Input, Modal, Row, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { tieStateWords } from './shared.tsx';

const { useRead, useAct, useForm } = screenHooks('ProductCommunities');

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
  const [state, setState] = useState<'watching' | 'active' | 'paused' | 'closed'>(
    current?.state ?? 'watching',
  );
  const [accountId, setAccountId] = useState<string>(current?.account?.id ?? 'none');
  const [reason, setReason] = useState(current?.state_reason ?? '');

  const save = useAct('venue.product_set', {
    refresh: ['venue.list', 'product.diagram_get'],
    onDone: onClose,
  });

  return (
    <Modal
      open
      title={t('productCommunities.tie.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Field label={t('productCommunities.tie.state')}>
          <Select
            value={state}
            onChange={(next) => setState(next as typeof state)}
            options={(['watching', 'active', 'paused', 'closed'] as const).map((v) => ({
              value: v,
              label: t(tieStateWords[v]),
            }))}
            closeLabel={t('productCommunities.action.close')}
            anchor="tie-state"
          />
        </Field>
        <Field label={t('productCommunities.tie.account')}>
          <Select
            value={accountId}
            onChange={setAccountId}
            options={[
              { value: 'none', label: t('productCommunities.tie.no_account') },
              ...accounts.map((acc) => ({ value: acc.id, label: `${acc.handle} (${acc.place.name})` })),
            ]}
            closeLabel={t('productCommunities.action.close')}
            anchor="tie-account"
          />
        </Field>
        <Field label={t('productCommunities.tie.reason')}>
          <Textarea value={reason} onChange={setReason} rows={3} anchor="tie-reason" />
        </Field>
        <ActAnswer
          act={save}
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
            act={save}
            input={{
              product_id: productId,
              venue_id: venue.id,
              state,
              account_id: accountId === 'none' ? null : accountId,
              ...(reason.trim().length >= 3 ? { state_reason: reason.trim() } : {}),
            }}
            label={t('productCommunities.action.save')}
            kind="ink"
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
  const { t } = useWords();
  useHold('dialog', true);
  const listen = useRead(
    'venue.listen_get',
    { product_id: productId, venue_id: venue.id },
    { events: ['venue.*'] },
  );
  const save = useAct('venue.listen_set', {
    refresh: ['venue.listen_get', 'venue.list', 'venue.opportunity_list'],
    onDone: onClose,
  });
  const [edited, setEdited] = useState<
    { query: string; language: string; state: 'active' | 'paused' }[] | null
  >(null);
  const [term, setTerm] = useState('');
  const [lang, setLang] = useState('en');

  const queries =
    edited ??
    (listen.state === 'ready'
      ? listen.data.queries.map((q) => ({ query: q.query, language: q.language, state: q.state }))
      : []);

  return (
    <Modal
      open
      title={t('productCommunities.listen.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Reading read={listen}>
        {() => (
          <Stack gap={12}>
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
                      setEdited(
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
                    onPress={() => setEdited(queries.filter((_, i) => i !== idx))}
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
                  setEdited([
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
              act={save}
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
                act={save}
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

export function OverrideDialog({ venue, onClose }: { venue: VenueRow; onClose: () => void }) {
  const { t } = useWords();
  useHold('dialog', true);
  const [tier, setTier] = useState<'default' | 'brief_only' | 'assisted_draft' | 'draft_ok'>(
    venue.override?.text_tier ?? 'default',
  );
  const [perDay, setPerDay] = useState(
    venue.override?.pacing?.account_per_day !== undefined
      ? String(venue.override.pacing.account_per_day)
      : '',
  );
  const [perWeek, setPerWeek] = useState(
    venue.override?.pacing?.account_per_week !== undefined
      ? String(venue.override.pacing.account_per_week)
      : '',
  );
  const [paused, setPaused] = useState(
    venue.override?.paused !== null && venue.override?.paused !== undefined,
  );

  const save = useAct('venue.override_set', {
    refresh: ['venue.list'],
    onDone: onClose,
  });

  const pacing =
    perDay.trim() !== '' || perWeek.trim() !== ''
      ? {
          ...(perDay.trim() !== '' ? { account_per_day: Number(perDay) } : {}),
          ...(perWeek.trim() !== '' ? { account_per_week: Number(perWeek) } : {}),
        }
      : null;

  return (
    <Modal
      open
      title={t('productCommunities.override.title', { name: venue.name })}
      closeLabel={t('productCommunities.action.close')}
      onClose={onClose}
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('productCommunities.override.about')}
        </Text>
        <Field label={t('productCommunities.override.tier')}>
          <Select
            value={tier}
            onChange={(next) => setTier(next as typeof tier)}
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
        <Field label={t('productCommunities.override.per_day')}>
          <Input value={perDay} onChange={setPerDay} anchor="override-per-day" />
        </Field>
        <Field label={t('productCommunities.override.per_week')}>
          <Input value={perWeek} onChange={setPerWeek} anchor="override-per-week" />
        </Field>
        <Checkbox
          label={t('productCommunities.override.paused')}
          checked={paused}
          onChange={setPaused}
          anchor="override-paused"
        />
        <ActAnswer
          act={save}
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
            act={save}
            input={{
              venue_id: venue.id,
              text_tier: tier === 'default' ? null : tier,
              pacing,
              paused,
            }}
            label={t('productCommunities.action.save')}
            kind="ink"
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
  useHold('dialog', true);
  const [kind, setKind] = useState<'reply_api' | 'post_api' | 'browser_post'>('reply_api');
  const [perDay, setPerDay] = useState('2');
  const [perWeek, setPerWeek] = useState('6');
  const [budgetCents, setBudgetCents] = useState('200');
  const [reason, setReason] = useState('');

  const accountId = venue.ties.find((tie) => tie.product_id === productId)?.account?.id ?? null;
  const propose = useAct('standing.propose', {
    refresh: ['standing.list'],
    onDone: onClose,
  });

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
            onChange={(next) => setKind(next as typeof kind)}
            options={[
              { value: 'reply_api', label: t('productCommunities.standing_kind.reply_api') },
              { value: 'post_api', label: t('productCommunities.standing_kind.post_api') },
              { value: 'browser_post', label: t('productCommunities.standing_kind.browser_post') },
            ]}
            closeLabel={t('productCommunities.action.close')}
            anchor="propose-kind"
          />
        </Field>
        <Field label={t('productCommunities.propose.per_day')}>
          <Input value={perDay} onChange={setPerDay} anchor="propose-per-day" />
        </Field>
        <Field label={t('productCommunities.propose.per_week')}>
          <Input value={perWeek} onChange={setPerWeek} anchor="propose-per-week" />
        </Field>
        <Field label={t('productCommunities.propose.budget')}>
          <Input value={budgetCents} onChange={setBudgetCents} anchor="propose-budget" />
        </Field>
        <Field label={t('productCommunities.propose.reason')}>
          <Textarea value={reason} onChange={setReason} rows={3} anchor="propose-reason" />
        </Field>
        <ActAnswer
          act={propose}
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
            act={propose}
            input={{
              product_id: productId,
              kind,
              venue_id: venue.id,
              account_id: accountId,
              route: kind === 'browser_post' ? 'browser' : 'api',
              scope: { text_kinds: [kind === 'post_api' ? 'post' : 'reply'] },
              caps: {
                per_day: Math.max(1, Number(perDay) || 1),
                per_week: Math.max(1, Number(perWeek) || 1),
              },
              budget_cents: Math.max(0, Number(budgetCents) || 0),
              reason: reason.trim(),
            }}
            label={t('productCommunities.action.propose_standing')}
            kind="ink"
            disabled={reason.trim().length < 3}
            anchor="propose-send"
            elsewhere
          />
        </Row>
      </Stack>
    </Modal>
  );
}
