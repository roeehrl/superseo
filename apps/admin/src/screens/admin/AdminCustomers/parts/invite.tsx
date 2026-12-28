/** The invitation of a first owner, while sign-up is closed: of a new organization, or of one whose owner never came. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Card, Col, Drawer, Field, Input, Link, Note, Select, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Detail, isBlank, orgReadings, type Plan } from './customer.ts';

const { useForm, useGo } = screenHooks('AdminCustomers');

interface Sent {
  readonly org_id: string;
  readonly name: string;
  readonly invitation: { readonly email: string; readonly expires_at: string };
}

function SentNote({ sent, link = false }: { sent: Sent; link?: boolean }) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Note
      state="fair"
      title={t('adminCustomers.invite.sent', { email: sent.invitation.email })}
      told
      anchor="invited"
    >
      <Stack gap={4}>
        <Text>{t('adminCustomers.invite.until', { at: format.dateTime(sent.invitation.expires_at) })}</Text>
        {link ? (
          <Link href={go.to('AdminCustomers', { org: sent.org_id })}>
            {t('adminCustomers.invite.open', { name: sent.name })}
          </Link>
        ) : null}
      </Stack>
    </Note>
  );
}

function NewForm({ plans, onSent }: { plans: readonly Plan[]; onSent: (sent: Sent) => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const form = useForm('customer.invite', { initial: {}, refresh: ['customer.list'], onDone: onSent });
  const [name, email, zone, language, plan] = [
    form.field('name'),
    form.field('email'),
    form.field('time_zone'),
    form.field('default_language'),
    form.field('plan'),
  ];
  const isEmpty = isBlank(name.value) || isBlank(email.value);
  return (
    <Col gap={12}>
      <Text size="small" tone="dim">
        {t('adminCustomers.invite.about')}
      </Text>
      <Field label={t('adminCustomers.invite.name')} error={name.error}>
        <Input value={name.value ?? ''} onChange={name.onChange} maxLength={120} anchor="invite-name" />
      </Field>
      <Field
        label={t('adminCustomers.invite.email')}
        hint={t('adminCustomers.invite.email_hint')}
        error={email.error}
      >
        <Input
          type="email"
          autoComplete="off"
          value={email.value ?? ''}
          onChange={email.onChange}
          anchor="invite-email"
        />
      </Field>
      <Field label={t('adminCustomers.list.plan')} error={plan.error}>
        <Select
          options={plans.map(({ key, name: label }) => ({ value: key, label }))}
          value={plan.value ?? null}
          empty={t('adminCustomers.invite.plan_first')}
          onChange={plan.onChange}
          closeLabel={words('answer.close')}
          anchor="invite-plan"
        />
      </Field>
      <Field
        label={t('adminCustomers.invite.zone')}
        hint={t('adminCustomers.invite.zone_hint')}
        error={zone.error}
      >
        <Input value={zone.value ?? ''} onChange={zone.onChange} maxLength={100} anchor="invite-zone" />
      </Field>
      <Field
        label={t('adminCustomers.invite.language')}
        hint={t('adminCustomers.invite.language_hint')}
        error={language.error}
      >
        <Input
          value={language.value ?? ''}
          onChange={language.onChange}
          maxLength={35}
          anchor="invite-language"
        />
      </Field>
      <ActButton
        form={form}
        label={t('adminCustomers.invite.send')}
        kind="ink"
        anchor="invite-send"
        disabled={isEmpty}
        reason={isEmpty ? t('adminCustomers.invite.first') : undefined}
      />
    </Col>
  );
}

export function InviteDrawer({ plans, onClose }: { plans: readonly Plan[]; onClose: () => void }) {
  const { t } = useWords();
  const { words } = useEngine();
  const [sent, setSent] = useState<Sent | null>(null);
  return (
    <Drawer
      open
      title={t('adminCustomers.invite.title')}
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="invite"
    >
      <Stack>
        {sent === null ? null : <SentNote sent={sent} link />}
        {/* A new one begins empty: the last was sent. */}
        <NewForm key={sent?.org_id ?? 'first'} plans={plans} onSent={setSent} />
      </Stack>
    </Drawer>
  );
}

/** Nobody has come yet, so the organization has no person at all. The links that were sent before stop working. */
export function InviteAgain({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const [sent, setSent] = useState<Sent | null>(null);
  const form = useForm('customer.invite', {
    initial: { org_id: detail.id },
    refresh: orgReadings,
    onDone: setSent,
  });
  const email = form.field('email');
  const isEmpty = isBlank(email.value);
  return (
    <Card title={t('adminCustomers.invite.again')} level={3} anchor="invite-again">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminCustomers.invite.again_about', { count: detail.invitations_open })}
        </Text>
        {sent === null ? null : <SentNote sent={sent} />}
        <Field label={t('adminCustomers.invite.email')} error={email.error}>
          <Input
            type="email"
            autoComplete="off"
            value={email.value ?? ''}
            onChange={email.onChange}
            anchor="invite-again-email"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminCustomers.invite.send')}
          anchor="invite-again-send"
          disabled={isEmpty}
          reason={isEmpty ? t('adminCustomers.invite.email_first') : undefined}
        />
      </Col>
    </Card>
  );
}
