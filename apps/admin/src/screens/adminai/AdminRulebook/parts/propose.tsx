/** Modal for proposing a new place or editing an existing rulebook entry (venue.propose). */
import { textTierWord } from '@superseo/i18n';
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { ChangedNote } from '@superseo/screens/form';
import {
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Modal,
  Note,
  Row,
  Select,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { routeLabel, type SelfPromotion, selfPromotionWords, type VenueFull } from './types.ts';

const { useForm, useParams } = screenHooks('AdminRulebook');

type WriteRoute = 'api' | 'browser' | 'by_hand' | 'pull_request' | 'none';
type ListenRoute = 'api' | 'browser' | 'by_hand' | 'none';
type TextTier = 'brief_only' | 'assisted_draft' | 'draft_ok';

interface RuleDraft {
  readonly id: number;
  readonly text: string;
  readonly source_url: string;
}

function parseIntInRange(raw: string, min: number, max?: number): number | 'invalid' {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min) return 'invalid';
  if (max !== undefined && num > max) return 'invalid';
  return num;
}

function parseOptionalInt(raw: string): number | null | 'invalid' {
  if (raw.trim() === '') return null;
  return parseIntInRange(raw, 1);
}

export function ProposeVenueModal({
  open,
  editing,
  onClose,
}: {
  open: boolean;
  editing: VenueFull | null;
  onClose: () => void;
}) {
  const { t, locale } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();
  const isEdit = editing !== null;

  const [network, setNetwork] = useState(editing?.network ?? '');
  const [community, setCommunity] = useState(editing?.community ?? '');
  const [name, setName] = useState(editing?.name ?? '');
  const [url, setUrl] = useState(editing?.url ?? '');
  const [postRoute, setPostRoute] = useState<WriteRoute>(editing?.post_route ?? 'by_hand');
  const [replyRoute, setReplyRoute] = useState<WriteRoute>(editing?.reply_route ?? 'by_hand');
  const [listenRoute, setListenRoute] = useState<ListenRoute>(editing?.listen_route ?? 'none');
  const [textTier, setTextTier] = useState<TextTier>(editing?.text_tier ?? 'assisted_draft');
  const [tierReason, setTierReason] = useState(editing?.tier_reason ?? '');
  const [selfPromotion, setSelfPromotion] = useState<string>(editing?.self_promotion ?? '');
  const [pacingDay, setPacingDay] = useState(
    editing?.pacing.account_per_day == null ? '' : String(editing.pacing.account_per_day),
  );
  const [pacingWeek, setPacingWeek] = useState(
    editing?.pacing.account_per_week == null ? '' : String(editing.pacing.account_per_week),
  );
  const [worksThere, setWorksThere] = useState(editing?.works_there ?? '');
  const [getsRemoved, setGetsRemoved] = useState(editing?.gets_removed ?? '');
  const [verifyEvery, setVerifyEvery] = useState(String(editing?.verification.every_days ?? 30));
  const [automationRule, setAutomationRule] = useState(editing?.automation_rule ?? '');
  const [accountRisk, setAccountRisk] = useState(editing?.account_risk ?? '');
  const [rules, setRules] = useState<readonly RuleDraft[]>(
    (editing?.rules ?? []).map((r, i) => ({ id: i + 1, text: r.text, source_url: r.source_url ?? '' })),
  );
  const [nextRuleId, setNextRuleId] = useState((editing?.rules.length ?? 0) + 1);
  const [isStricter, setIsStricter] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const initialEntry = {
    name: editing?.name ?? '',
    ...(editing?.url ? { url: editing.url } : {}),
    post_route: (editing?.post_route ?? 'by_hand') as WriteRoute,
    reply_route: (editing?.reply_route ?? 'by_hand') as WriteRoute,
    listen_route: (editing?.listen_route ?? 'none') as ListenRoute,
    text_tier: (editing?.text_tier ?? 'assisted_draft') as TextTier,
    verify_every_days: editing?.verification.every_days ?? 30,
    ...(editing?.tier_reason ? { tier_reason: editing.tier_reason } : {}),
    ...(editing?.self_promotion ? { self_promotion: editing.self_promotion } : {}),
    ...(editing?.pacing ? { pacing: editing.pacing } : {}),
    ...(editing?.works_there ? { works_there: editing.works_there } : {}),
    ...(editing?.gets_removed ? { gets_removed: editing.gets_removed } : {}),
    ...(editing?.automation_rule ? { automation_rule: editing.automation_rule } : {}),
    ...(editing?.account_risk ? { account_risk: editing.account_risk } : {}),
    ...(editing?.rules
      ? {
          rules: editing.rules.map((r) => ({
            text: r.text,
            ...(r.source_url === null ? {} : { source_url: r.source_url }),
          })),
        }
      : {}),
  };

  const form = useForm('venue.propose', {
    initial: {
      ...(isEdit ? { venue_id: editing.id } : { network: '' }),
      entry: initialEntry,
      is_stricter: false,
    },
    ...(isEdit ? { source: { entry: initialEntry } } : {}),
    record: editing?.id ?? 'new',
    refresh: ['venue.list', 'venue.get'],
    onDone: (created) => {
      setConfirmDiscard(false);
      setParams({ change: created.id });
      onClose();
    },
  });

  useHold('dialog', open);
  useHold('dirty', open && form.isDirty);

  const syncForm = (patch: {
    network?: string;
    community?: string;
    name?: string;
    url?: string;
    postRoute?: WriteRoute;
    replyRoute?: WriteRoute;
    listenRoute?: ListenRoute;
    textTier?: TextTier;
    tierReason?: string;
    selfPromotion?: string;
    pacingDay?: string;
    pacingWeek?: string;
    worksThere?: string;
    getsRemoved?: string;
    verifyEvery?: string;
    automationRule?: string;
    accountRisk?: string;
    rules?: readonly RuleDraft[];
    isStricter?: boolean;
  }) => {
    const curNetwork = (patch.network ?? network).trim();
    const curCommunity = (patch.community ?? community).trim();
    const curName = (patch.name ?? name).trim();
    const curUrl = (patch.url ?? url).trim();
    const curPost = patch.postRoute ?? postRoute;
    const curReply = patch.replyRoute ?? replyRoute;
    const curListen = patch.listenRoute ?? listenRoute;
    const curTier = patch.textTier ?? textTier;
    const curTierReason = (patch.tierReason ?? tierReason).trim();
    const curSelfPromo = patch.selfPromotion ?? selfPromotion;
    const curDay = parseOptionalInt(patch.pacingDay ?? pacingDay);
    const curWeek = parseOptionalInt(patch.pacingWeek ?? pacingWeek);
    const curWorks = (patch.worksThere ?? worksThere).trim();
    const curRemoved = (patch.getsRemoved ?? getsRemoved).trim();
    const curDays = parseIntInRange(patch.verifyEvery ?? verifyEvery, 1, 365);
    const curAuto = (patch.automationRule ?? automationRule).trim();
    const curRisk = (patch.accountRisk ?? accountRisk).trim();
    const curRules = (patch.rules ?? rules)
      .filter((r) => r.text.trim() !== '')
      .map((r) => ({
        text: r.text.trim(),
        ...(r.source_url.trim() === '' ? {} : { source_url: r.source_url.trim() }),
      }));
    const curStricter = patch.isStricter ?? isStricter;

    const pacing = {
      ...(editing?.pacing ?? {}),
      ...(curDay === null || curDay === 'invalid' ? {} : { account_per_day: curDay }),
      ...(curWeek === null || curWeek === 'invalid' ? {} : { account_per_week: curWeek }),
    };

    const entry = {
      name: curName,
      ...(curUrl === '' ? {} : { url: curUrl }),
      post_route: curPost,
      reply_route: curReply,
      listen_route: curListen,
      text_tier: curTier,
      ...(curDays === 'invalid' ? {} : { verify_every_days: curDays }),
      ...(curTierReason === '' ? {} : { tier_reason: curTierReason }),
      ...(curSelfPromo === '' ? {} : { self_promotion: curSelfPromo as SelfPromotion }),
      ...(Object.keys(pacing).length === 0 ? {} : { pacing }),
      ...(curWorks === '' ? {} : { works_there: curWorks }),
      ...(curRemoved === '' ? {} : { gets_removed: curRemoved }),
      ...(curAuto === '' ? {} : { automation_rule: curAuto }),
      ...(curRisk === '' ? {} : { account_risk: curRisk }),
      ...(curRules.length === 0 && !isEdit ? {} : { rules: curRules }),
    };

    form.set({
      ...(isEdit
        ? { venue_id: editing.id }
        : {
            network: curNetwork,
            ...(curCommunity === '' ? { community: undefined } : { community: curCommunity }),
          }),
      entry,
      is_stricter: curStricter,
    });
  };

  const daysParsed = parseIntInRange(verifyEvery, 1, 365);
  const daysError = daysParsed === 'invalid' ? t('adminRulebook.propose.verify_every_invalid') : undefined;
  const pacingDayError =
    parseOptionalInt(pacingDay) === 'invalid' ? t('adminRulebook.propose.pacing_invalid') : undefined;
  const pacingWeekError =
    parseOptionalInt(pacingWeek) === 'invalid' ? t('adminRulebook.propose.pacing_invalid') : undefined;

  const networkOk = isEdit || /^[a-z][a-z0-9_]{1,60}$/.test(network.trim());
  const blockReason =
    daysError ??
    pacingDayError ??
    pacingWeekError ??
    (name.trim().length < 1 || !networkOk ? t('adminRulebook.propose.incomplete') : undefined);

  const requestClose = () => {
    if (form.isDirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      size="large"
      title={
        isEdit
          ? t('adminRulebook.propose.title_edit', { name: editing.community ?? editing.name })
          : t('adminRulebook.propose.title_add')
      }
      closeLabel={words('answer.close')}
      onClose={requestClose}
      anchor="propose-venue-modal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminRulebook.propose.sub')}
        </Text>
        {confirmDiscard ? (
          <Note
            state="watch"
            title={t('adminRulebook.propose.discard_title')}
            anchor="propose-venue-discard-note"
            actions={
              <Row wrap gap={8}>
                <Button
                  label={t('adminRulebook.propose.discard_keep')}
                  size="small"
                  onPress={() => setConfirmDiscard(false)}
                />
                <Button
                  label={t('adminRulebook.propose.discard_yes')}
                  size="small"
                  kind="danger"
                  anchor="propose-venue-discard-yes"
                  onPress={() => {
                    setConfirmDiscard(false);
                    onClose();
                  }}
                />
              </Row>
            }
          />
        ) : null}
        <ChangedNote changed={form.changed} labels={{ entry: t('adminRulebook.propose.name') }} />

        {isEdit ? null : (
          <Row wrap gap={12}>
            <Field
              label={t('adminRulebook.propose.network')}
              hint={t('adminRulebook.propose.network_hint')}
              error={form.errors.network}
            >
              <Input
                value={network}
                onChange={(value) => {
                  setNetwork(value);
                  syncForm({ network: value });
                }}
                anchor="propose-network"
              />
            </Field>
            <Field label={t('adminRulebook.propose.community')} error={form.errors.community}>
              <Input
                value={community}
                onChange={(value) => {
                  setCommunity(value);
                  syncForm({ community: value });
                }}
                anchor="propose-community"
              />
            </Field>
          </Row>
        )}

        <Field label={t('adminRulebook.propose.name')} error={form.errors['entry.name']}>
          <Input
            value={name}
            onChange={(value) => {
              setName(value);
              syncForm({ name: value });
            }}
            anchor="propose-name"
          />
        </Field>
        <Field label={t('adminRulebook.propose.url')} error={form.errors['entry.url']}>
          <Input
            value={url}
            onChange={(value) => {
              setUrl(value);
              syncForm({ url: value });
            }}
            anchor="propose-url"
          />
        </Field>

        <Row wrap gap={12}>
          <Field label={t('adminRulebook.propose.post_route')}>
            <Select
              value={postRoute}
              onChange={(value) => {
                const next = value as WriteRoute;
                setPostRoute(next);
                syncForm({ postRoute: next });
              }}
              closeLabel={words('answer.close')}
              options={(['api', 'browser', 'by_hand', 'pull_request', 'none'] as const).map((r) => ({
                value: r,
                label: routeLabel(r, t, locale),
              }))}
            />
          </Field>
          <Field label={t('adminRulebook.propose.reply_route')}>
            <Select
              value={replyRoute}
              onChange={(value) => {
                const next = value as WriteRoute;
                setReplyRoute(next);
                syncForm({ replyRoute: next });
              }}
              closeLabel={words('answer.close')}
              options={(['api', 'browser', 'by_hand', 'pull_request', 'none'] as const).map((r) => ({
                value: r,
                label: routeLabel(r, t, locale),
              }))}
            />
          </Field>
          <Field label={t('adminRulebook.propose.listen_route')}>
            <Select
              value={listenRoute}
              onChange={(value) => {
                const next = value as ListenRoute;
                setListenRoute(next);
                syncForm({ listenRoute: next });
              }}
              closeLabel={words('answer.close')}
              options={(['api', 'browser', 'by_hand', 'none'] as const).map((r) => ({
                value: r,
                label: routeLabel(r, t, locale),
              }))}
            />
          </Field>
        </Row>

        <Row wrap gap={12}>
          <Field label={t('adminRulebook.propose.text_tier')}>
            <Select
              value={textTier}
              onChange={(value) => {
                const next = value as TextTier;
                setTextTier(next);
                syncForm({ textTier: next });
              }}
              closeLabel={words('answer.close')}
              options={(['brief_only', 'assisted_draft', 'draft_ok'] as const).map((tier) => ({
                value: tier,
                label: textTierWord(locale, tier),
              }))}
            />
          </Field>
          <Field label={t('adminRulebook.propose.self_promotion')}>
            <Select
              value={selfPromotion}
              onChange={(value) => {
                setSelfPromotion(value);
                syncForm({ selfPromotion: value });
              }}
              closeLabel={words('answer.close')}
              options={[
                { value: '', label: t('adminRulebook.self_promotion.not_stated') },
                ...(['welcome', 'case_by_case', 'limited', 'banned'] as const).map((s) => ({
                  value: s,
                  label: t(selfPromotionWords[s]),
                })),
              ]}
            />
          </Field>
        </Row>

        <Field label={t('adminRulebook.propose.tier_reason')}>
          <Textarea
            value={tierReason}
            onChange={(value) => {
              setTierReason(value);
              syncForm({ tierReason: value });
            }}
            anchor="propose-tier-reason"
          />
        </Field>

        <Row wrap gap={12}>
          <Field label={t('adminRulebook.propose.pacing_per_day')} error={pacingDayError}>
            <Input
              value={pacingDay}
              onChange={(value) => {
                setPacingDay(value);
                syncForm({ pacingDay: value });
              }}
              anchor="propose-pacing-day"
            />
          </Field>
          <Field label={t('adminRulebook.propose.pacing_per_week')} error={pacingWeekError}>
            <Input
              value={pacingWeek}
              onChange={(value) => {
                setPacingWeek(value);
                syncForm({ pacingWeek: value });
              }}
              anchor="propose-pacing-week"
            />
          </Field>
          <Field
            label={t('adminRulebook.propose.verify_every')}
            error={daysError ?? form.errors['entry.verify_every_days']}
          >
            <Input
              value={verifyEvery}
              onChange={(value) => {
                setVerifyEvery(value);
                syncForm({ verifyEvery: value });
              }}
              anchor="propose-verify-every"
            />
          </Field>
        </Row>

        <Field label={t('adminRulebook.propose.works_there')}>
          <Textarea
            value={worksThere}
            onChange={(value) => {
              setWorksThere(value);
              syncForm({ worksThere: value });
            }}
            anchor="propose-works-there"
          />
        </Field>
        <Field label={t('adminRulebook.propose.gets_removed')}>
          <Textarea
            value={getsRemoved}
            onChange={(value) => {
              setGetsRemoved(value);
              syncForm({ getsRemoved: value });
            }}
            anchor="propose-gets-removed"
          />
        </Field>
        <Field label={t('adminRulebook.propose.automation_rule')}>
          <Textarea
            value={automationRule}
            onChange={(value) => {
              setAutomationRule(value);
              syncForm({ automationRule: value });
            }}
            anchor="propose-automation-rule"
          />
        </Field>
        <Field label={t('adminRulebook.propose.account_risk')}>
          <Textarea
            value={accountRisk}
            onChange={(value) => {
              setAccountRisk(value);
              syncForm({ accountRisk: value });
            }}
            anchor="propose-account-risk"
          />
        </Field>

        <Stack gap={8}>
          <Row justify="spread" align="center">
            <Text size="small" weight={600}>
              {t('adminRulebook.propose.rules_title')}
            </Text>
            <Button
              label={t('adminRulebook.propose.rule_add')}
              size="small"
              icon="plus"
              anchor="propose-rule-add"
              onPress={() => {
                const updated = [...rules, { id: nextRuleId, text: '', source_url: '' }];
                setNextRuleId(nextRuleId + 1);
                setRules(updated);
                syncForm({ rules: updated });
              }}
            />
          </Row>
          {rules.map((rule, idx) => (
            <Card key={rule.id} level={4} anchor={`propose-rule-${idx + 1}`}>
              <Stack gap={8}>
                <Field label={t('adminRulebook.propose.rule_text')}>
                  <Input
                    value={rule.text}
                    onChange={(value) => {
                      const updated = rules.map((r) => (r.id === rule.id ? { ...r, text: value } : r));
                      setRules(updated);
                      syncForm({ rules: updated });
                    }}
                  />
                </Field>
                <Row wrap gap={8} align="end">
                  <Field label={t('adminRulebook.propose.rule_source')}>
                    <Input
                      value={rule.source_url}
                      onChange={(value) => {
                        const updated = rules.map((r) =>
                          r.id === rule.id ? { ...r, source_url: value } : r,
                        );
                        setRules(updated);
                        syncForm({ rules: updated });
                      }}
                    />
                  </Field>
                  <Button
                    label={t('adminRulebook.propose.rule_remove')}
                    size="small"
                    kind="ghost"
                    onPress={() => {
                      const updated = rules.filter((r) => r.id !== rule.id);
                      setRules(updated);
                      syncForm({ rules: updated });
                    }}
                  />
                </Row>
              </Stack>
            </Card>
          ))}
        </Stack>

        <Checkbox
          label={t('adminRulebook.propose.is_stricter')}
          checked={isStricter}
          onChange={(checked) => {
            setIsStricter(checked);
            syncForm({ isStricter: checked });
          }}
          anchor="propose-is-stricter"
        />
        <ActButton
          form={form}
          label={t('adminRulebook.propose.submit')}
          kind="primary"
          anchor="propose-venue-submit"
          reason={blockReason}
          done={t('adminRulebook.propose.done')}
        />
      </Stack>
    </Modal>
  );
}
