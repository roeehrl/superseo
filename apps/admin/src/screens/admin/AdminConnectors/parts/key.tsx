/** Setting the credential of an app: the owner alone, and never an agent (24 section 8). */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Field, Input, Text } from '@superseo/ui';
import { type Detail, refresh } from './connector.ts';

const { useForm } = screenHooks('AdminConnectors');

export function KeyForm({ detail }: { detail: Detail }) {
  const { t, format } = useWords();
  const { text, parts } = detail.key.takes;
  // What was typed is forgotten as soon as it was sent, and "show the call" leaves it out.
  const form = useForm('connector.key_set', { initial: { connector_id: detail.id }, refresh });
  const field = form.field('credential');
  // An app that takes one plain text has a name for it too, and then the name says what goes in.
  const isOne = parts.length === 0;
  const typed = field.value;
  const values = typeof typed === 'object' ? typed : {};
  const missing = isOne
    ? typeof typed === 'string' && typed.trim() !== ''
      ? []
      : [t('adminConnectors.set.text')]
    : parts.flatMap(({ name, required }) => (required && !values[name]?.trim() ? [name] : []));
  const set = (name: string, value: string) => {
    const { [name]: _, ...others } = values;
    const next = value === '' ? others : { ...others, [name]: value };
    field.onChange(Object.keys(next).length === 0 ? undefined : next);
  };
  return (
    <Card title={t('adminConnectors.set.title')} level={3} anchor="set-key">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminConnectors.set.about')}
        </Text>
        {isOne ? (
          <Field
            label={t('adminConnectors.set.text')}
            hint={text ?? t('adminConnectors.set.secret')}
            error={field.error}
          >
            <Input
              value={typeof typed === 'string' ? typed : ''}
              onChange={(value) => field.onChange(value === '' ? undefined : value)}
              secret
              mono
              autoComplete="off"
              anchor="key-text"
            />
          </Field>
        ) : (
          parts.map(({ name, required }) => (
            <Field
              key={name}
              label={name}
              hint={t(required ? 'adminConnectors.set.secret' : 'adminConnectors.set.optional')}
              error={form.errors[`credential.${name}`]}
            >
              <Input
                value={values[name] ?? ''}
                onChange={(value) => set(name, value)}
                secret
                mono
                autoComplete="off"
                anchor={`key-${name}`}
              />
            </Field>
          ))
        )}
        {isOne || field.error === undefined ? null : (
          <Text size="small" tone="foul">
            {field.error}
          </Text>
        )}
        <ActButton
          form={form}
          label={t('adminConnectors.set.save')}
          done={t('adminConnectors.set.saved')}
          kind="ink"
          anchor="save-key"
          disabled={missing.length > 0}
          reason={
            missing.length === 0
              ? undefined
              : t('adminConnectors.set.incomplete', { names: format.list(missing) })
          }
        />
      </Col>
    </Card>
  );
}
