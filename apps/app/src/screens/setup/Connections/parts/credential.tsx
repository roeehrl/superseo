/**
 * What a person does to connect: a consent at the provider, an app to install, or a key to type. What is typed goes
 * in once. The form forgets it as soon as it was sent, and "show the call" leaves it out.
 */
import { ActButton } from '@superseo/screens/answer';
import { type DataOf, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import type { Form } from '@superseo/screens/form';
import { Button, Checkbox, Col, Field, Input, Mono, Note, Text } from '@superseo/ui';
import type { Connection, Provider } from './connection.ts';

const { useForm } = screenHooks('Connections');

const refresh = ['connection.list', 'connection.catalog', 'connection.get'] as const;

const saveWords = {
  consent: 'connections.form.save.consent',
  app_install: 'connections.form.save.app_install',
  values: 'connections.form.save.values',
  nothing: 'connections.form.save.nothing',
} as const satisfies Record<NonNullable<Provider['asks']['how']>, string>;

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
  // Drawn, so that what the server says of it stands here and not beside the button.
  form.field('values');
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
          <Mono size="small">{asks.scopes.join(' · ')}</Mono>
        </Col>
      )}
      {asks.fields.map((field) => (
        <Field
          key={field.name}
          label={field.label}
          hint={field.secret ? t('connections.form.write_only') : undefined}
          error={form.errors[`values.${field.name}`] ?? form.errors[field.name]}
        >
          <Input
            value={values[field.name] ?? ''}
            onChange={(text) => set({ values: { ...values, [field.name]: text } })}
            secret={field.secret}
            mono
            autoComplete="off"
            anchor={`field-${field.name}`}
          />
        </Field>
      ))}
      {gives.writes.some(({ route }) => route === 'api' || route === 'pull_request') ? (
        <Checkbox
          label={t('connections.form.can_write')}
          detail={t('connections.form.can_write_about')}
          checked={can_write}
          onChange={(checked) => set({ can_write: checked })}
        />
      ) : null}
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

/** Connecting something new. */
export function ConnectForm({ provider }: { provider: Provider }) {
  const { t } = useWords();
  const save = useSaveWords(provider);
  const { asks } = provider;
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
        <Field label={t('connections.form.host')} hint={t('connections.form.host_hint')} error={host.error}>
          <Input
            value={host.value ?? ''}
            onChange={host.onChange}
            autoComplete="off"
            maxLength={253}
            anchor="connect-host"
          />
        </Field>
      ) : null}
      <Asked provider={provider} form={form} save={save} />
    </Col>
  );
}

/** Connecting one again: after it lost its access, or to change what it may do. */
export function RepairForm({ connection, provider }: { connection: Connection; provider: Provider }) {
  const save = useSaveWords(provider);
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
      <Asked provider={provider} form={form} save={save} />
    </Col>
  );
}
