/** The request to delete an organization. Nothing is deleted until the platform owner approves it. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Field, Input, Text } from '@superseo/ui';
import { useState } from 'react';
import { type Detail, isBlank } from './customer.ts';
import { ReasonField } from './reason.tsx';

const { useForm } = screenHooks('AdminCustomers');

export function Delete({ detail }: { detail: Detail }) {
  const { t } = useWords();
  const [typed, setTyped] = useState('');
  const form = useForm('customer.delete', {
    initial: { org_id: detail.id },
    refresh: ['approval.list', 'customer.list', 'customer.get', 'audit.list'],
  });
  const reason = form.field('reason');
  const isNamed = typed.trim() === detail.name;
  const isEmpty = isBlank(reason.value) || !isNamed;
  return (
    <Card title={t('adminCustomers.delete.title')} level={2} edge="foul" anchor="delete">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminCustomers.delete.about')}
        </Text>
        <ReasonField
          label={t('adminCustomers.reason.label')}
          hint={t('adminCustomers.delete.reason_hint')}
          field={reason}
          anchor="delete-reason"
        />
        <Field label={t('adminCustomers.delete.type', { name: detail.name })}>
          <Input value={typed} onChange={setTyped} maxLength={120} autoComplete="off" anchor="delete-name" />
        </Field>
        <ActButton
          form={form}
          label={t('adminCustomers.delete.ask')}
          kind="danger"
          anchor="delete-ask"
          disabled={isEmpty}
          reason={isEmpty ? t('adminCustomers.delete.first') : undefined}
          elsewhere
        />
        <ActAnswer act={form.act} label={t('adminCustomers.delete.ask')} />
      </Col>
    </Card>
  );
}
