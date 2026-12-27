/** Modal for proposing a new place or editing an existing rulebook entry (venue.propose). */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Checkbox, Field, Input, Modal, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import type { VenueFull } from './types.ts';

const { useAct, useParams } = screenHooks('AdminRulebook');

type WriteRoute = 'api' | 'browser' | 'by_hand' | 'pull_request' | 'none';
type ListenRoute = 'api' | 'browser' | 'by_hand' | 'none';
type TextTier = 'brief_only' | 'assisted_draft' | 'draft_ok';

export function ProposeVenueModal({
  open,
  editing,
  onClose,
}: {
  open: boolean;
  editing: VenueFull | null;
  onClose: () => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [, setParams] = useParams();

  const [network, setNetwork] = useState(editing?.network ?? '');
  const [community, setCommunity] = useState(editing?.community ?? '');
  const [name, setName] = useState(editing?.name ?? '');
  const [url, setUrl] = useState(editing?.url ?? '');
  const [postRoute, setPostRoute] = useState<WriteRoute>(editing?.post_route ?? 'by_hand');
  const [replyRoute, setReplyRoute] = useState<WriteRoute>(editing?.reply_route ?? 'by_hand');
  const [listenRoute, setListenRoute] = useState<ListenRoute>(editing?.listen_route ?? 'none');
  const [textTier, setTextTier] = useState<TextTier>(editing?.text_tier ?? 'assisted_draft');
  const [verifyEvery, setVerifyEvery] = useState(String(editing?.verification.every_days ?? 30));
  const [automationRule, setAutomationRule] = useState(editing?.automation_rule ?? '');
  const [accountRisk, setAccountRisk] = useState(editing?.account_risk ?? '');
  const [isStricter, setIsStricter] = useState(false);

  const propose = useAct('venue.propose', {
    refresh: ['venue.list', 'venue.get'],
    onDone: (created) => {
      setParams({ change: created.id });
      onClose();
    },
  });

  const isEdit = editing !== null;
  const days = Number(verifyEvery);
  const canSubmit =
    name.trim().length >= 1 &&
    Number.isInteger(days) &&
    days >= 1 &&
    days <= 365 &&
    (isEdit || /^[a-z][a-z0-9_]{1,60}$/.test(network.trim()));

  const input = {
    ...(isEdit
      ? { venue_id: editing.id }
      : {
          network: network.trim(),
          ...(community.trim() === '' ? {} : { community: community.trim() }),
        }),
    entry: {
      name: name.trim(),
      ...(url.trim() === '' ? {} : { url: url.trim() }),
      post_route: postRoute,
      reply_route: replyRoute,
      listen_route: listenRoute,
      text_tier: textTier,
      verify_every_days: Number.isInteger(days) && days >= 1 ? days : 30,
      ...(automationRule.trim() === '' ? {} : { automation_rule: automationRule.trim() }),
      ...(accountRisk.trim() === '' ? {} : { account_risk: accountRisk.trim() }),
    },
    is_stricter: isStricter,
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
      onClose={onClose}
      anchor="propose-venue-modal"
    >
      <Stack gap={12}>
        <Text size="small" tone="dim">
          {t('adminRulebook.propose.sub')}
        </Text>
        {isEdit ? null : (
          <>
            <Field label={t('adminRulebook.propose.network')} hint={t('adminRulebook.propose.network_hint')}>
              <Input value={network} onChange={setNetwork} anchor="propose-network" />
            </Field>
            <Field label={t('adminRulebook.propose.community')}>
              <Input value={community} onChange={setCommunity} anchor="propose-community" />
            </Field>
          </>
        )}
        <Field label={t('adminRulebook.propose.name')}>
          <Input value={name} onChange={setName} anchor="propose-name" />
        </Field>
        <Field label={t('adminRulebook.propose.url')}>
          <Input value={url} onChange={setUrl} anchor="propose-url" />
        </Field>
        <Field label={t('adminRulebook.propose.post_route')}>
          <Select
            value={postRoute}
            onChange={(value) => setPostRoute(value as WriteRoute)}
            closeLabel={words('answer.close')}
            options={(['api', 'browser', 'by_hand', 'pull_request', 'none'] as const).map((r) => ({
              value: r,
              label: r,
            }))}
          />
        </Field>
        <Field label={t('adminRulebook.propose.reply_route')}>
          <Select
            value={replyRoute}
            onChange={(value) => setReplyRoute(value as WriteRoute)}
            closeLabel={words('answer.close')}
            options={(['api', 'browser', 'by_hand', 'pull_request', 'none'] as const).map((r) => ({
              value: r,
              label: r,
            }))}
          />
        </Field>
        <Field label={t('adminRulebook.propose.listen_route')}>
          <Select
            value={listenRoute}
            onChange={(value) => setListenRoute(value as ListenRoute)}
            closeLabel={words('answer.close')}
            options={(['api', 'browser', 'by_hand', 'none'] as const).map((r) => ({
              value: r,
              label: r,
            }))}
          />
        </Field>
        <Field label={t('adminRulebook.propose.text_tier')}>
          <Select
            value={textTier}
            onChange={(value) => setTextTier(value as TextTier)}
            closeLabel={words('answer.close')}
            options={(['brief_only', 'assisted_draft', 'draft_ok'] as const).map((tier) => ({
              value: tier,
              label: tier,
            }))}
          />
        </Field>
        <Field label={t('adminRulebook.propose.verify_every')}>
          <Input value={verifyEvery} onChange={setVerifyEvery} anchor="propose-verify-every" />
        </Field>
        <Field label={t('adminRulebook.propose.automation_rule')}>
          <Textarea value={automationRule} onChange={setAutomationRule} anchor="propose-automation-rule" />
        </Field>
        <Field label={t('adminRulebook.propose.account_risk')}>
          <Textarea value={accountRisk} onChange={setAccountRisk} anchor="propose-account-risk" />
        </Field>
        <Checkbox
          label={t('adminRulebook.propose.is_stricter')}
          checked={isStricter}
          onChange={setIsStricter}
          anchor="propose-is-stricter"
        />
        <ActButton
          act={propose}
          input={input}
          label={t('adminRulebook.propose.submit')}
          kind="primary"
          anchor="propose-venue-submit"
          reason={!canSubmit ? t('adminRulebook.propose.incomplete') : undefined}
          done={t('adminRulebook.propose.done')}
        />
      </Stack>
    </Modal>
  );
}
