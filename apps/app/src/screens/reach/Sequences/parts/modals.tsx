/** Modals for creating a sequence and proposing an email_first standing approval. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Field, Input, Modal, Note, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import {
  leadKinds,
  leadKindWords,
  type Mailbox,
  type SequenceLeadKind,
  type StandingChoices,
} from './shared.ts';

const { useForm, useGo } = screenHooks('Sequences');

export function CreateSequenceModal({
  open,
  defaultProductId,
  mailboxes,
  onClose,
}: {
  open: boolean;
  defaultProductId: string;
  mailboxes: readonly Mailbox[];
  onClose: () => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const products = useProducts();
  const productItems = products.state === 'ready' ? products.data.items : [];

  const form = useForm('outreach.sequence_create', {
    initial: {
      product_id: defaultProductId,
      lead_kind: 'buyer',
      mailbox_id: mailboxes[0]?.id ?? null,
      opt_out_line: t('sequences.create.opt_out_default'),
      cap_per_day: 10,
      steps: [],
      facts_used: [],
      claims_left_out: [],
      campaign_id: null,
      not_before: null,
      not_after: null,
      sending_hours: null,
    },
    refresh: ['outreach.sequence_list'],
    thenGo: (data) => {
      onClose();
      go('SequenceDetail', { sequence: data.id });
    },
  });

  const productField = form.field('product_id');
  const kindField = form.field('lead_kind');
  const nameField = form.field('name');
  const mailboxField = form.field('mailbox_id');
  const capField = form.field('cap_per_day');
  const optOutField = form.field('opt_out_line');
  const noteField = form.field('note');

  return (
    <Modal
      open={open}
      title={t('sequences.create.title')}
      closeLabel={t('sequences.close')}
      onClose={onClose}
      anchor="create-sequence-modal"
      footer={
        <>
          <Button label={t('sequences.cancel')} onPress={onClose} />
          <ActButton form={form} label={t('sequences.create')} kind="ink" anchor="create-sequence-submit" />
        </>
      }
    >
      <Stack gap={12}>
        {productItems.length === 0 ? (
          <Note state="watch" title={t('sequences.create.no_products')} />
        ) : (
          <Field label={t('sequences.create.product')} error={productField.error}>
            <Select
              label={t('sequences.create.product')}
              value={productField.value ?? ''}
              onChange={(next) => productField.onChange(next)}
              options={productItems.map((p) => ({ value: p.id, label: p.name }))}
              closeLabel={t('sequences.close')}
              anchor="create-sequence-product"
            />
          </Field>
        )}
        <Field label={t('sequences.create.lead_kind')} error={kindField.error}>
          <Select
            label={t('sequences.create.lead_kind')}
            value={kindField.value ?? 'buyer'}
            onChange={(next) => kindField.onChange(next as SequenceLeadKind)}
            options={leadKinds.map((one) => ({ value: one, label: t(leadKindWords[one]) }))}
            closeLabel={t('sequences.close')}
            anchor="create-sequence-kind"
          />
        </Field>
        <Field label={t('sequences.create.name')} error={nameField.error}>
          <Input
            label={t('sequences.create.name')}
            value={nameField.value ?? ''}
            onChange={(val) => nameField.onChange(val === '' ? undefined : val)}
            placeholder={t('sequences.create.name_placeholder')}
            anchor="create-sequence-name"
          />
        </Field>
        <Field label={t('sequences.create.mailbox')} error={mailboxField.error}>
          <Select
            label={t('sequences.create.mailbox')}
            value={mailboxField.value ?? ''}
            onChange={(next) => mailboxField.onChange(next === '' ? null : next)}
            options={[
              { value: '', label: t('sequences.create.mailbox_none') },
              ...mailboxes.map((box) => ({ value: box.id, label: box.address })),
            ]}
            closeLabel={t('sequences.close')}
            anchor="create-sequence-mailbox"
          />
        </Field>
        <Field label={t('sequences.create.cap')} error={capField.error}>
          <Input
            label={t('sequences.create.cap')}
            value={capField.value === undefined ? '' : String(capField.value)}
            onChange={(val) => {
              const parsed = Number.parseInt(val, 10);
              capField.onChange(Number.isNaN(parsed) ? undefined : parsed);
            }}
            anchor="create-sequence-cap"
          />
        </Field>
        <Field label={t('sequences.create.opt_out')} error={optOutField.error}>
          <Input
            label={t('sequences.create.opt_out')}
            value={optOutField.value ?? ''}
            onChange={(val) => optOutField.onChange(val === '' ? undefined : val)}
            anchor="create-sequence-opt-out"
          />
        </Field>
        <Field label={t('sequences.create.note')} error={noteField.error}>
          <Textarea
            label={t('sequences.create.note')}
            value={noteField.value ?? ''}
            onChange={(val) => noteField.onChange(val === '' ? undefined : val)}
            anchor="create-sequence-note"
          />
        </Field>
      </Stack>
    </Modal>
  );
}

export function ProposeStandingModal({
  open,
  choices,
  defaultProductId,
  onClose,
}: {
  open: boolean;
  choices: StandingChoices | null;
  defaultProductId: string;
  onClose: () => void;
}) {
  const { t } = useWords();
  const go = useGo();

  const emailChoices = (choices?.from ?? []).filter(
    (one) => one.kind === 'email_first' && one.mailbox !== null,
  );
  const productChoices = choices?.products ?? [];
  const chosenProduct =
    productChoices.find((p) => p.product_id === defaultProductId) ?? productChoices[0] ?? null;

  const [selectedProductId, setSelectedProductId] = useState(chosenProduct?.product_id ?? '');
  const activeProduct =
    productChoices.find((p) => p.product_id === selectedProductId) ?? chosenProduct ?? null;
  const audiences = activeProduct?.audiences ?? [];
  const [selectedAudienceId, setSelectedAudienceId] = useState(audiences[0]?.id ?? '');
  const [selectedMailboxId, setSelectedMailboxId] = useState(emailChoices[0]?.mailbox?.id ?? '');
  const [capDay, setCapDay] = useState('12');
  const [capWeek, setCapWeek] = useState('50');
  const [budgetUsd, setBudgetUsd] = useState('12');
  const [reason, setReason] = useState('');

  const activeAudience = audiences.find((a) => a.id === selectedAudienceId) ?? audiences[0] ?? null;
  const activeMailboxChoice =
    emailChoices.find((c) => c.mailbox?.id === selectedMailboxId) ?? emailChoices[0] ?? null;

  const form = useForm('standing.propose', {
    initial: {
      kind: 'email_first',
      route: 'api',
      product_id: activeProduct?.product_id ?? defaultProductId,
      mailbox_id: activeMailboxChoice?.mailbox?.id ?? null,
      scope: {
        lead_kind: activeMailboxChoice?.lead_kind ?? 'buyer',
        ...(activeAudience === null
          ? {}
          : {
              audience_rule: {
                audience_id: activeAudience.id,
                traits: activeAudience.traits,
                roles: activeAudience.roles,
                disqualifiers: activeAudience.disqualifiers,
              },
            }),
      },
      caps: { per_day: 12, per_week: 50 },
      budget_cents: 1200,
      reason: '',
    },
    refresh: ['standing.list'],
    thenGo: (data) => {
      onClose();
      go('StandingApprovalDetail', { standing: data.standing_approval.id });
    },
  });

  const syncFields = (next: {
    productId?: string;
    audienceId?: string;
    mailboxId?: string;
    day?: string;
    week?: string;
    budget?: string;
    why?: string;
  }) => {
    const pid = next.productId ?? activeProduct?.product_id ?? '';
    const prod = productChoices.find((p) => p.product_id === pid) ?? activeProduct;
    const aid = next.audienceId ?? activeAudience?.id ?? '';
    const aud = prod?.audiences.find((a) => a.id === aid) ?? prod?.audiences[0] ?? null;
    const mid = next.mailboxId ?? activeMailboxChoice?.mailbox?.id ?? '';
    const box = emailChoices.find((c) => c.mailbox?.id === mid) ?? emailChoices[0] ?? null;
    const perDay = Number.parseInt(next.day ?? capDay, 10);
    const perWeek = Number.parseInt(next.week ?? capWeek, 10);
    const usd = Number.parseFloat(next.budget ?? budgetUsd);
    form.set({
      product_id: prod?.product_id ?? pid,
      mailbox_id: box?.mailbox?.id ?? null,
      scope: {
        lead_kind: box?.lead_kind ?? 'buyer',
        ...(aud === null
          ? {}
          : {
              audience_rule: {
                audience_id: aud.id,
                traits: aud.traits,
                roles: aud.roles,
                disqualifiers: aud.disqualifiers,
              },
            }),
      },
      caps: {
        ...(Number.isNaN(perDay) ? {} : { per_day: perDay }),
        ...(Number.isNaN(perWeek) ? {} : { per_week: perWeek }),
      },
      budget_cents: Number.isNaN(usd) ? 0 : Math.round(usd * 100),
      reason: next.why ?? reason,
    });
  };

  return (
    <Modal
      open={open}
      title={t('sequences.standing_modal.title')}
      closeLabel={t('sequences.close')}
      onClose={onClose}
      anchor="propose-standing-modal"
      footer={
        <>
          <Button label={t('sequences.cancel')} onPress={onClose} />
          <ActButton
            form={form}
            label={t('sequences.propose')}
            kind="primary"
            anchor="propose-standing-submit"
          />
        </>
      }
    >
      <Stack gap={12}>
        <Note title={t('sequences.standing_modal.note')} state="sea" />
        {emailChoices.length === 0 || productChoices.length === 0 ? (
          <Text size="small" tone="dim">
            {t('sequences.standing_modal.no_choices')}
          </Text>
        ) : (
          <>
            <Field label={t('sequences.standing_modal.product')}>
              <Select
                label={t('sequences.standing_modal.product')}
                value={activeProduct?.product_id ?? ''}
                onChange={(val) => {
                  setSelectedProductId(val);
                  const nextProd = productChoices.find((p) => p.product_id === val);
                  const firstAud = nextProd?.audiences[0]?.id ?? '';
                  setSelectedAudienceId(firstAud);
                  syncFields({ productId: val, audienceId: firstAud });
                }}
                options={productChoices.map((p) => ({ value: p.product_id, label: p.name }))}
                closeLabel={t('sequences.close')}
                anchor="standing-modal-product"
              />
            </Field>
            <Field label={t('sequences.standing_modal.mailbox')}>
              <Select
                label={t('sequences.standing_modal.mailbox')}
                value={activeMailboxChoice?.mailbox?.id ?? ''}
                onChange={(val) => {
                  setSelectedMailboxId(val);
                  syncFields({ mailboxId: val });
                }}
                options={emailChoices.flatMap((c) =>
                  c.mailbox === null ? [] : [{ value: c.mailbox.id, label: c.mailbox.address }],
                )}
                closeLabel={t('sequences.close')}
                anchor="standing-modal-mailbox"
              />
            </Field>
            {audiences.length > 0 ? (
              <Field label={t('sequences.standing_modal.audience')}>
                <Select
                  label={t('sequences.standing_modal.audience')}
                  value={activeAudience?.id ?? ''}
                  onChange={(val) => {
                    setSelectedAudienceId(val);
                    syncFields({ audienceId: val });
                  }}
                  options={audiences.map((a) => ({ value: a.id, label: a.name }))}
                  closeLabel={t('sequences.close')}
                  anchor="standing-modal-audience"
                />
              </Field>
            ) : null}
            <Field label={t('sequences.standing_modal.cap_day')}>
              <Input
                label={t('sequences.standing_modal.cap_day')}
                value={capDay}
                onChange={(val) => {
                  setCapDay(val);
                  syncFields({ day: val });
                }}
                anchor="standing-modal-cap-day"
              />
            </Field>
            <Field label={t('sequences.standing_modal.cap_week')}>
              <Input
                label={t('sequences.standing_modal.cap_week')}
                value={capWeek}
                onChange={(val) => {
                  setCapWeek(val);
                  syncFields({ week: val });
                }}
                anchor="standing-modal-cap-week"
              />
            </Field>
            <Field label={t('sequences.standing_modal.budget')}>
              <Input
                label={t('sequences.standing_modal.budget')}
                value={budgetUsd}
                onChange={(val) => {
                  setBudgetUsd(val);
                  syncFields({ budget: val });
                }}
                anchor="standing-modal-budget"
              />
            </Field>
            <Field label={t('sequences.standing_modal.reason')} error={form.errors.reason}>
              <Textarea
                label={t('sequences.standing_modal.reason')}
                value={reason}
                onChange={(val) => {
                  setReason(val);
                  syncFields({ why: val });
                }}
                placeholder={t('sequences.standing_modal.reason_placeholder')}
                anchor="standing-modal-reason"
              />
            </Field>
          </>
        )}
      </Stack>
    </Modal>
  );
}
