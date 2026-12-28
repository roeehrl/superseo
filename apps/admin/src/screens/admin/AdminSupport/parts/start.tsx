/** Form to start a new "view as" support session (Owner only, DANGER confirm, fresh sign-in). */
import { ActButton } from '@superseo/screens/answer';
import { useEveryPage } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Col, Field, Note, Select, Text, Textarea } from '@superseo/ui';
import { mainRoleWords, refresh } from './support.ts';

const { useReadPages, useForm } = screenHooks('AdminSupport');

const roleOptions = ['viewer', 'member', 'admin', 'owner'] as const;

export function StartSessionCard({ hasOpen }: { hasOpen: boolean }) {
  const { t } = useWords();
  const { words } = useEngine();
  const customers = useReadPages('customer.list', { limit: 100 }, { events: [] });
  useEveryPage(customers);
  const form = useForm('support.view_as_start', {
    initial: { role: 'viewer' as const, reason: '' },
    refresh,
  });
  const orgField = form.field('org_id');
  const roleField = form.field('role');
  const reasonField = form.field('reason');
  const orgOptions = customers.items.map((org) => ({ value: org.id, label: org.name }));
  const isOrgsLoading = customers.state === 'loading' && orgOptions.length === 0;
  const isOrgsRefused = customers.state === 'refused';
  const isOrgsFailed = customers.state === 'failed';
  const trimmed = (reasonField.value ?? '').trim();
  const isIncomplete = !orgField.value || trimmed.length < 3;

  return (
    <Card title={t('adminSupport.start.title')} level={2} anchor="start-session">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t(hasOpen ? 'adminSupport.start.open_blocked' : 'adminSupport.start.about')}
        </Text>
        {customers.state === 'refused' ? (
          <Note
            state="foul"
            title={customers.refusal?.next?.text ?? t('adminSupport.start.org_failed')}
            anchor="start-orgs-refused"
          />
        ) : isOrgsFailed ? (
          <Note
            state="foul"
            title={t('adminSupport.start.org_failed')}
            anchor="start-orgs-failed"
            actions={
              <Button
                label={t('adminSupport.start.org_retry')}
                size="small"
                anchor="start-orgs-retry"
                onPress={customers.retry}
              />
            }
          />
        ) : null}
        <Field label={t('adminSupport.start.org')} error={orgField.error}>
          <Select
            options={orgOptions}
            value={orgField.value ?? null}
            onChange={(value) => orgField.onChange(value)}
            empty={
              isOrgsLoading
                ? t('adminSupport.start.org_loading')
                : orgOptions.length === 0
                  ? t('adminSupport.start.org_none')
                  : t('adminSupport.start.org_empty')
            }
            closeLabel={words('answer.close')}
            disabled={hasOpen || isOrgsLoading || isOrgsRefused || isOrgsFailed || orgOptions.length === 0}
            anchor="start-org"
          />
        </Field>
        <Field
          label={t('adminSupport.start.role')}
          hint={t('adminSupport.start.role_hint')}
          error={roleField.error}
        >
          <Select
            options={roleOptions.map((value) => ({ value, label: t(mainRoleWords[value]) }))}
            value={roleField.value ?? 'viewer'}
            onChange={(value) => roleField.onChange(value)}
            closeLabel={words('answer.close')}
            disabled={hasOpen}
            anchor="start-role"
          />
        </Field>
        <Field
          label={t('adminSupport.start.reason')}
          hint={t('adminSupport.start.reason_hint')}
          error={reasonField.error}
        >
          <Textarea
            value={reasonField.value ?? ''}
            onChange={reasonField.onChange}
            rows={3}
            maxLength={1000}
            disabled={hasOpen}
            anchor="start-reason"
          />
        </Field>
        <ActButton
          form={form}
          label={t('adminSupport.start.submit')}
          done={t('adminSupport.start.done')}
          kind="ink"
          anchor="start-submit"
          disabled={hasOpen || isIncomplete}
          reason={
            hasOpen
              ? t('adminSupport.start.open_blocked')
              : isIncomplete
                ? t('adminSupport.start.incomplete')
                : undefined
          }
        />
      </Col>
    </Card>
  );
}
