/** Modals for creating a sequence and proposing an email_first standing approval. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { useProducts } from '@superseo/screens/shell';
import { Button, Field, Input, Modal, Note, Row, Select, Stack, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import {
  leadKinds,
  leadKindWords,
  type Mailbox,
  type SequenceLeadKind,
  type StandingChoices,
} from './shared.ts';

const { useForm, useGo } = screenHooks('Sequences');

function CreateSequenceForm({
  defaultProductId,
  mailboxes,
  onClose,
}: {
  defaultProductId: string;
  mailboxes: readonly Mailbox[];
  onClose: () => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const products = useProducts();
  const productItems = products.state === 'ready' ? products.data.items : [];
  const [capText, setCapText] = useState('10');
  const [capError, setCapError] = useState<string | undefined>(undefined);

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
      <Field label={t('sequences.create.cap')} error={capError ?? capField.error}>
        <Input
          label={t('sequences.create.cap')}
          value={capText}
          onChange={(val) => {
            setCapText(val);
            const trimmed = val.trim();
            if (!/^\d+$/.test(trimmed) || Number.parseInt(trimmed, 10) < 1) {
              setCapError(t('sequences.standing_modal.invalid_number'));
              return;
            }
            setCapError(undefined);
            capField.onChange(Number.parseInt(trimmed, 10));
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
      <Row wrap gap={8}>
        <Button label={t('sequences.cancel')} onPress={onClose} />
        <ActButton
          form={form}
          label={t('sequences.create')}
          kind="ink"
          disabled={capError !== undefined}
          reason={capError}
          anchor="create-sequence-submit"
        />
      </Row>
    </Stack>
  );
}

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
  return (
    <Modal
      open={open}
      title={t('sequences.create.title')}
      closeLabel={t('sequences.close')}
      onClose={onClose}
      anchor="create-sequence-modal"
    >
      {open ? (
        <CreateSequenceForm defaultProductId={defaultProductId} mailboxes={mailboxes} onClose={onClose} />
      ) : null}
    </Modal>
  );
}

function ProposeStandingForm({
  choices,
  defaultProductId,
  onClose,
}: {
  choices: StandingChoices | null;
  defaultProductId: string;
  onClose: () => void;
}) {
  const { t, format } = useWords();
  const go = useGo();

  const emailChoices = (choices?.from ?? []).filter(
    (one) => one.kind === 'email_first' && one.mailbox !== null,
  );
  const productChoices = choices?.products ?? [];
  const firstProduct =
    productChoices.find((p) => p.product_id === defaultProductId) ?? productChoices[0] ?? null;
  const firstAudience = firstProduct?.audiences[0] ?? null;
  const firstMailboxChoice = emailChoices[0] ?? null;

  const [capDayText, setCapDayText] = useState('12');
  const [capWeekText, setCapWeekText] = useState('50');
  const [budgetText, setBudgetText] = useState('12');
  const [capDayError, setCapDayError] = useState<string | undefined>(undefined);
  const [capWeekError, setCapWeekError] = useState<string | undefined>(undefined);
  const [budgetError, setBudgetError] = useState<string | undefined>(undefined);

  const form = useForm('standing.propose', {
    initial: {
      kind: 'email_first',
      route: 'api',
      product_id: firstProduct?.product_id ?? defaultProductId,
      mailbox_id: firstMailboxChoice?.mailbox?.id ?? null,
      scope: {
        lead_kind: firstMailboxChoice?.lead_kind ?? 'buyer',
        ...(firstAudience === null
          ? {}
          : {
              audience_rule: {
                audience_id: firstAudience.id,
                traits: firstAudience.traits,
                roles: firstAudience.roles,
                disqualifiers: firstAudience.disqualifiers,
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

  const productField = form.field('product_id');
  const mailboxField = form.field('mailbox_id');
  const scopeField = form.field('scope');
  const reasonField = form.field('reason');
  const capsError = form.errors.caps;
  const capDayFieldError = capDayError ?? form.errors['caps.per_day'] ?? capsError;
  const capWeekFieldError = capWeekError ?? form.errors['caps.per_week'] ?? capsError;
  const budgetFieldError = budgetError ?? form.errors.budget_cents;
  const audienceFieldError = form.errors['scope.audience_rule'] ?? scopeField.error;

  const activeProduct =
    productChoices.find((p) => p.product_id === productField.value) ?? firstProduct ?? null;
  const audiences = activeProduct?.audiences ?? [];
  const currentAudienceId = scopeField.value?.audience_rule?.audience_id ?? '';
  const activeAudience = audiences.find((a) => a.id === currentAudienceId) ?? audiences[0] ?? null;
  const activeMailboxChoice =
    emailChoices.find((c) => c.mailbox?.id === mailboxField.value) ?? firstMailboxChoice ?? null;

  const hasLocalError = capDayError !== undefined || capWeekError !== undefined || budgetError !== undefined;
  const firstLocalError = capDayError ?? capWeekError ?? budgetError;

  const scopeFor = (
    audience: (typeof audiences)[number] | null,
    mailboxChoice: (typeof emailChoices)[number] | null,
  ) => ({
    lead_kind: mailboxChoice?.lead_kind ?? 'buyer',
    ...(audience === null
      ? {}
      : {
          audience_rule: {
            audience_id: audience.id,
            traits: audience.traits,
            roles: audience.roles,
            disqualifiers: audience.disqualifiers,
          },
        }),
  });

  const currentCaps = form.values.caps ?? { per_day: 12, per_week: 50 };

  return (
    <Stack gap={12}>
      <Note title={t('sequences.standing_modal.note')} state="sea" />
      {emailChoices.length === 0 || productChoices.length === 0 ? (
        <Stack gap={12}>
          <Text size="small" tone="dim">
            {t('sequences.standing_modal.no_choices')}
          </Text>
          <Row wrap gap={8}>
            <Button label={t('sequences.cancel')} onPress={onClose} />
          </Row>
        </Stack>
      ) : (
        <>
          <Field label={t('sequences.standing_modal.product')} error={productField.error}>
            <Select
              label={t('sequences.standing_modal.product')}
              value={activeProduct?.product_id ?? ''}
              onChange={(val) => {
                const nextProd = productChoices.find((p) => p.product_id === val) ?? null;
                const nextAud = nextProd?.audiences[0] ?? null;
                form.set({
                  product_id: val,
                  scope: scopeFor(nextAud, activeMailboxChoice),
                });
              }}
              options={productChoices.map((p) => ({ value: p.product_id, label: p.name }))}
              closeLabel={t('sequences.close')}
              anchor="standing-modal-product"
            />
          </Field>
          <Field label={t('sequences.standing_modal.mailbox')} error={mailboxField.error}>
            <Select
              label={t('sequences.standing_modal.mailbox')}
              value={activeMailboxChoice?.mailbox?.id ?? ''}
              onChange={(val) => {
                const nextBox = emailChoices.find((c) => c.mailbox?.id === val) ?? null;
                form.set({
                  mailbox_id: nextBox?.mailbox?.id ?? null,
                  scope: scopeFor(activeAudience, nextBox),
                });
              }}
              options={emailChoices.flatMap((c) =>
                c.mailbox === null ? [] : [{ value: c.mailbox.id, label: c.mailbox.address }],
              )}
              closeLabel={t('sequences.close')}
              anchor="standing-modal-mailbox"
            />
          </Field>
          {activeMailboxChoice?.cap_ceiling ? (
            <Text size="tiny" tone="dim" anchor="standing-modal-cap-ceiling">
              {t('sequences.standing_modal.cap_ceiling', {
                day: format.number(activeMailboxChoice.cap_ceiling.per_day),
                week: format.number(activeMailboxChoice.cap_ceiling.per_week),
              })}
            </Text>
          ) : null}
          {audiences.length > 0 ? (
            <Field label={t('sequences.standing_modal.audience')} error={audienceFieldError}>
              <Select
                label={t('sequences.standing_modal.audience')}
                value={activeAudience?.id ?? ''}
                onChange={(val) => {
                  const nextAud = audiences.find((a) => a.id === val) ?? null;
                  form.set({
                    scope: scopeFor(nextAud, activeMailboxChoice),
                  });
                }}
                options={audiences.map((a) => ({ value: a.id, label: a.name }))}
                closeLabel={t('sequences.close')}
                anchor="standing-modal-audience"
              />
            </Field>
          ) : null}
          <Field label={t('sequences.standing_modal.cap_day')} error={capDayFieldError}>
            <Input
              label={t('sequences.standing_modal.cap_day')}
              value={capDayText}
              onChange={(val) => {
                setCapDayText(val);
                const trimmed = val.trim();
                if (!/^\d+$/.test(trimmed) || Number.parseInt(trimmed, 10) < 1) {
                  setCapDayError(t('sequences.standing_modal.invalid_number'));
                  return;
                }
                setCapDayError(undefined);
                form.set({
                  caps: { ...currentCaps, per_day: Number.parseInt(trimmed, 10) },
                });
              }}
              anchor="standing-modal-cap-day"
            />
          </Field>
          <Field label={t('sequences.standing_modal.cap_week')} error={capWeekFieldError}>
            <Input
              label={t('sequences.standing_modal.cap_week')}
              value={capWeekText}
              onChange={(val) => {
                setCapWeekText(val);
                const trimmed = val.trim();
                if (!/^\d+$/.test(trimmed) || Number.parseInt(trimmed, 10) < 1) {
                  setCapWeekError(t('sequences.standing_modal.invalid_number'));
                  return;
                }
                setCapWeekError(undefined);
                form.set({
                  caps: { ...currentCaps, per_week: Number.parseInt(trimmed, 10) },
                });
              }}
              anchor="standing-modal-cap-week"
            />
          </Field>
          <Field label={t('sequences.standing_modal.budget')} error={budgetFieldError}>
            <Input
              label={t('sequences.standing_modal.budget')}
              value={budgetText}
              onChange={(val) => {
                setBudgetText(val);
                const trimmed = val.trim();
                if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
                  setBudgetError(t('sequences.standing_modal.invalid_budget'));
                  return;
                }
                const parsed = Number.parseFloat(trimmed);
                if (!Number.isFinite(parsed) || parsed < 0) {
                  setBudgetError(t('sequences.standing_modal.invalid_budget'));
                  return;
                }
                setBudgetError(undefined);
                form.set({ budget_cents: Math.round(parsed * 100) });
              }}
              anchor="standing-modal-budget"
            />
          </Field>
          <Field label={t('sequences.standing_modal.reason')} error={reasonField.error}>
            <Textarea
              label={t('sequences.standing_modal.reason')}
              value={reasonField.value ?? ''}
              onChange={(val) => reasonField.onChange(val)}
              placeholder={t('sequences.standing_modal.reason_placeholder')}
              anchor="standing-modal-reason"
            />
          </Field>
          <Row wrap gap={8}>
            <Button label={t('sequences.cancel')} onPress={onClose} />
            <ActButton
              form={form}
              label={t('sequences.propose')}
              kind="primary"
              disabled={hasLocalError}
              reason={firstLocalError}
              anchor="propose-standing-submit"
            />
          </Row>
        </>
      )}
    </Stack>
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
  return (
    <Modal
      open={open}
      title={t('sequences.standing_modal.title')}
      closeLabel={t('sequences.close')}
      onClose={onClose}
      anchor="propose-standing-modal"
    >
      {open ? (
        <ProposeStandingForm choices={choices} defaultProductId={defaultProductId} onClose={onClose} />
      ) : null}
    </Modal>
  );
}
