/**
 * What a person does to connect: a consent at the provider, an app to install, or a key to type. What is typed goes
 * in once. The form forgets it as soon as it was sent, and "show the call" leaves it out.
 */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import type { Form } from '@superseo/screens/form';
import { Button, Checkbox, Col, Field, Input, Note, Row, Segments, Text, Textarea } from '@superseo/ui';
import { useState } from 'react';
import { Platform } from 'react-native';
import type { Connection, Provider } from './connection.ts';
import { scopeLabel } from './labels.ts';

const { useForm } = screenHooks('Connections');

const refresh = ['connection.list', 'connection.catalog', 'connection.get'] as const;

const saveWords = {
  consent: 'connections.form.save.consent',
  app_install: 'connections.form.save.app_install',
  values: 'connections.form.save.values',
  nothing: 'connections.form.save.nothing',
} as const satisfies Record<NonNullable<Provider['asks']['how']>, string>;

function isMultilineKeyField(field: Provider['asks']['fields'][number]): boolean {
  if (/(?:private_key|key_file|service_account|pem)/i.test(field.name)) return true;
  return /\(\.p8\)|\bPEM\b|key file|service account/i.test(field.label);
}

function keyFileAccept(field: Provider['asks']['fields'][number]): string {
  if (/key_file|service_account/i.test(field.name) || /service account/i.test(field.label)) {
    return '.json,.txt';
  }
  return '.p8,.pem,.key,.txt';
}

function KeyFileButton({
  label,
  accept,
  anchor,
  onRead,
}: {
  label: string;
  accept: string;
  anchor: string;
  onRead: (text: string) => void;
}) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (file === undefined) return;
      void file.text().then(onRead, () => {});
    };
    input.click();
  };
  return <Button label={label} size="small" kind="ghost" icon="upload" anchor={anchor} onPress={pick} />;
}

type Answered = DataOf<'main', 'connection.connect'>;
interface Common {
  readonly can_write?: boolean | undefined;
  readonly values?: Record<string, string> | undefined;
}

/** Where the person goes to agree, or that nothing is left to do. */
function Next({ provider, answered }: { provider: Provider; answered: Answered }) {
  const { t, format } = useWords();
  const { platform } = useEngine();
  const { consent } = answered;
  if (consent === null)
    return <Note state="fair" title={t('connections.form.saved')} told anchor="connected" />;
  return (
    <Note
      state="sea"
      told
      title={t('connections.form.agree', { name: provider.name, at: format.time(consent.expires_at) })}
      anchor="consent"
      actions={
        <Button
          label={t('connections.form.open', { name: provider.name })}
          kind="ink"
          iconEnd="open"
          anchor="open-provider"
          onPress={() => void platform.outside.open(consent.url)}
        />
      }
    />
  );
}

function Asked<Input extends Common>({
  provider,
  form,
  save,
}: {
  provider: Provider;
  form: Form<Input, Answered>;
  save: string;
}) {
  const { t, format } = useWords();
  const { asks, gives } = provider;
  const { values = {}, can_write = false } = form.values as Common;
  const set = (change: Common) => form.set(change as Partial<Input>);
  // Register `values` so server-side field errors attach cleanly and render visibly below.
  const valuesField = form.field('values');
  const missing = asks.fields.filter(({ name, required }) => required && (values[name] ?? '') === '');
  return (
    <>
      <Text size="small" tone="dim">
        {asks.steps}
      </Text>
      {asks.scopes.length === 0 ? null : (
        <Col gap={4}>
          <Text size="small" weight={600}>
            {t('connections.form.scopes')}
          </Text>
          <Text size="small" tone="dim">
            {asks.scopes.map((scope) => scopeLabel(scope, (key) => t(key as never))).join(' · ')}
          </Text>
        </Col>
      )}
      {asks.fields.map((field) => {
        const multiline = isMultilineKeyField(field);
        const onChange = (text: string) => set({ values: { ...values, [field.name]: text } });
        return (
          <Field
            key={field.name}
            label={field.label}
            hint={
              multiline
                ? t('connections.form.key_file_hint')
                : field.secret
                  ? t('connections.form.write_only')
                  : undefined
            }
            error={form.errors[`values.${field.name}`] ?? form.errors[field.name]}
          >
            <Col gap={8}>
              {multiline ? (
                <Textarea
                  value={values[field.name] ?? ''}
                  onChange={onChange}
                  secret={field.secret}
                  mono
                  rows={4}
                  autoComplete="off"
                  anchor={`field-${field.name}`}
                />
              ) : (
                <Input
                  value={values[field.name] ?? ''}
                  onChange={onChange}
                  secret={field.secret}
                  mono
                  autoComplete="off"
                  anchor={`field-${field.name}`}
                />
              )}
              {multiline ? (
                <Row>
                  <KeyFileButton
                    label={t('connections.form.choose_key_file')}
                    accept={keyFileAccept(field)}
                    anchor={`field-${field.name}-file`}
                    onRead={onChange}
                  />
                </Row>
              ) : null}
            </Col>
          </Field>
        );
      })}
      {gives.writes.some(({ route }) => route === 'api' || route === 'pull_request') ? (
        <Checkbox
          label={t('connections.form.can_write')}
          detail={t('connections.form.can_write_about')}
          checked={can_write}
          onChange={(checked) => set({ can_write: checked })}
        />
      ) : null}
      {valuesField.error === undefined || form.errors.values === undefined ? null : (
        <Note state="foul" told title={form.errors.values} anchor="values-error" />
      )}
      <ActButton
        form={form}
        label={save}
        kind="primary"
        anchor="save-credential"
        reason={
          missing.length === 0
            ? undefined
            : t('connections.form.incomplete', { names: format.list(missing.map(({ label }) => label)) })
        }
        disabled={missing.length > 0}
      />
    </>
  );
}

export function useSaveWords(provider: Provider): string {
  const { t } = useWords();
  return t(saveWords[provider.asks.how ?? 'nothing'], { name: provider.name });
}

type GmailAuthMode = 'oauth' | 'service_account' | 'refresh_token';

function GmailModeFields<Input extends Common>({
  mode,
  form,
}: {
  mode: Exclude<GmailAuthMode, 'oauth'>;
  form: Form<Input, Answered>;
}) {
  const { t, format } = useWords();
  const { values = {}, can_write = false } = form.values as Common;
  const set = (change: Common) => form.set(change as Partial<Input>);
  const valuesField = form.field('values');
  const setValue = (name: string, text: string) => set({ values: { ...values, [name]: text } });

  const mailbox = values.mailbox ?? '';
  const keyFile = values.key_file ?? '';
  const refreshToken = values.refresh_token ?? '';
  const clientId = values.client_id ?? '';
  const clientSecret = values.client_secret ?? '';

  const missing: string[] = [];
  if (mode === 'service_account') {
    if (mailbox.trim() === '') missing.push(t('connections.form.gmail_sa_mailbox'));
    if (keyFile.trim() === '') missing.push(t('connections.form.gmail_sa_key_file'));
  } else {
    if (refreshToken.trim() === '') missing.push(t('connections.form.gmail_rt_token'));
    if ((clientId.trim() === '') !== (clientSecret.trim() === '')) {
      missing.push(
        clientId.trim() === ''
          ? t('connections.form.gmail_rt_client_id')
          : t('connections.form.gmail_rt_client_secret'),
      );
    }
  }

  return (
    <>
      <Note state="sea" title={t(`connections.form.gmail_mode.${mode}`)}>
        <Text size="small">
          {t(
            mode === 'service_account'
              ? 'connections.form.gmail_sa_guide'
              : 'connections.form.gmail_rt_guide',
          )}
        </Text>
      </Note>
      {mode === 'service_account' ? (
        <>
          <Field
            label={t('connections.form.gmail_sa_mailbox')}
            hint={t('connections.form.gmail_sa_mailbox_hint')}
            error={form.errors['values.mailbox']}
          >
            <Input
              value={mailbox}
              onChange={(text) => setValue('mailbox', text)}
              autoComplete="off"
              anchor="field-mailbox"
            />
          </Field>
          <Field
            label={t('connections.form.gmail_sa_key_file')}
            hint={t('connections.form.key_file_hint')}
            error={form.errors['values.key_file']}
          >
            <Col gap={8}>
              <Textarea
                value={keyFile}
                onChange={(text) => setValue('key_file', text)}
                secret
                mono
                rows={4}
                autoComplete="off"
                anchor="field-key_file"
              />
              <Row>
                <KeyFileButton
                  label={t('connections.form.choose_key_file')}
                  accept=".json,.txt"
                  anchor="field-key_file-file"
                  onRead={(text) => setValue('key_file', text)}
                />
              </Row>
            </Col>
          </Field>
        </>
      ) : (
        <>
          <Field
            label={t('connections.form.gmail_rt_token')}
            hint={t('connections.form.write_only')}
            error={form.errors['values.refresh_token']}
          >
            <Input
              value={refreshToken}
              onChange={(text) => setValue('refresh_token', text)}
              secret
              mono
              autoComplete="off"
              anchor="field-refresh_token"
            />
          </Field>
          <Field label={t('connections.form.gmail_rt_client_id')} error={form.errors['values.client_id']}>
            <Input
              value={clientId}
              onChange={(text) => setValue('client_id', text)}
              mono
              autoComplete="off"
              anchor="field-client_id"
            />
          </Field>
          <Field
            label={t('connections.form.gmail_rt_client_secret')}
            hint={t('connections.form.write_only')}
            error={form.errors['values.client_secret']}
          >
            <Input
              value={clientSecret}
              onChange={(text) => setValue('client_secret', text)}
              secret
              mono
              autoComplete="off"
              anchor="field-client_secret"
            />
          </Field>
          <Field
            label={t('connections.form.gmail_rt_mailbox')}
            hint={t('connections.form.gmail_rt_mailbox_hint')}
            error={form.errors['values.mailbox']}
          >
            <Input
              value={mailbox}
              onChange={(text) => setValue('mailbox', text)}
              autoComplete="off"
              anchor="field-mailbox"
            />
          </Field>
        </>
      )}
      <Checkbox
        label={t('connections.form.can_write')}
        detail={t('connections.form.can_write_about')}
        checked={can_write}
        onChange={(checked) => set({ can_write: checked })}
      />
      {valuesField.error === undefined || form.errors.values === undefined ? null : (
        <Note state="foul" told title={form.errors.values} anchor="values-error" />
      )}
      <ActButton
        form={form}
        label={t('connections.form.save.values')}
        kind="primary"
        anchor="save-credential"
        reason={
          missing.length === 0 ? undefined : t('connections.form.incomplete', { names: format.list(missing) })
        }
        disabled={missing.length > 0}
      />
    </>
  );
}

/** Connecting something new. */
export function ConnectForm({ provider }: { provider: Provider }) {
  const { t } = useWords();
  const save = useSaveWords(provider);
  const { asks } = provider;
  const isChromeWebStore = provider.provider === 'chrome_web_store';
  const isGmail = provider.provider === 'gmail';
  const [gmailMode, setGmailMode] = useState<GmailAuthMode>('oauth');
  const form = useForm('connection.connect', {
    record: provider.provider,
    initial: {
      provider: provider.provider,
      label: '',
      ...(asks.needs_host ? { host: '' } : {}),
      can_write: false,
      ...(asks.fields.length === 0 ? {} : { values: {} }),
    },
    refresh,
  });
  const label = form.field('label');
  const host = form.field('host');
  if (form.act.now.state === 'ok') return <Next provider={provider} answered={form.act.now.data} />;
  return (
    <Col gap={16}>
      <Field label={t('connections.form.label')} hint={t('connections.form.label_hint')} error={label.error}>
        <Input value={label.value ?? ''} onChange={label.onChange} maxLength={200} anchor="connect-label" />
      </Field>
      {asks.needs_host ? (
        <Field
          label={t(isChromeWebStore ? 'connections.form.cws_host' : 'connections.form.host')}
          hint={t(isChromeWebStore ? 'connections.form.cws_host_hint' : 'connections.form.host_hint')}
          error={host.error}
        >
          <Input
            value={host.value ?? ''}
            onChange={host.onChange}
            autoComplete="off"
            maxLength={253}
            anchor="connect-host"
          />
        </Field>
      ) : null}
      {isGmail ? (
        <Segments<GmailAuthMode>
          label={t('connections.form.gmail_mode')}
          value={gmailMode}
          onChange={(next) => {
            setGmailMode(next);
            form.set({ values: undefined });
          }}
          anchor="gmail-auth-mode"
          options={[
            { value: 'oauth', label: t('connections.form.gmail_mode.oauth') },
            { value: 'service_account', label: t('connections.form.gmail_mode.service_account') },
            { value: 'refresh_token', label: t('connections.form.gmail_mode.refresh_token') },
          ]}
        />
      ) : null}
      {isGmail && gmailMode !== 'oauth' ? (
        <GmailModeFields mode={gmailMode} form={form} />
      ) : (
        <Asked provider={provider} form={form} save={save} />
      )}
    </Col>
  );
}

/** Connecting one again: after it lost its access, or to change what it may do. */
export function RepairForm({ connection, provider }: { connection: Connection; provider: Provider }) {
  const { t } = useWords();
  const save = useSaveWords(provider);
  const isGmail = provider.provider === 'gmail';
  const [gmailMode, setGmailMode] = useState<GmailAuthMode>('oauth');
  const form = useForm('connection.reconnect', {
    initial: {
      connection_id: connection.id,
      can_write: connection.access.can_write,
      ...(provider.asks.fields.length === 0 ? {} : { values: {} }),
    },
    refresh,
  });
  if (form.act.now.state === 'ok') return <Next provider={provider} answered={form.act.now.data} />;
  return (
    <Col gap={16}>
      {isGmail ? (
        <Segments<GmailAuthMode>
          label={t('connections.form.gmail_mode')}
          value={gmailMode}
          onChange={(next) => {
            setGmailMode(next);
            form.set({ values: undefined });
          }}
          anchor="gmail-auth-mode"
          options={[
            { value: 'oauth', label: t('connections.form.gmail_mode.oauth') },
            { value: 'service_account', label: t('connections.form.gmail_mode.service_account') },
            { value: 'refresh_token', label: t('connections.form.gmail_mode.refresh_token') },
          ]}
        />
      ) : null}
      {isGmail && gmailMode !== 'oauth' ? (
        <GmailModeFields mode={gmailMode} form={form} />
      ) : (
        <Asked provider={provider} form={form} save={save} />
      )}
    </Col>
  );
}
