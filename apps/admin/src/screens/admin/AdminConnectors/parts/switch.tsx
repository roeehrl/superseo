/** Turning an app off for everyone, and on again. Both ask why, and both say first whom it touches. */
import { ActButton } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Col, Field, Input, Note, Text } from '@superseo/ui';
import { type Detail, refresh } from './connector.ts';

const { useForm } = screenHooks('AdminConnectors');

const kinds = {
  off: {
    operation: 'connector.disable',
    title: 'adminConnectors.switch.off_title',
    about: 'adminConnectors.switch.off_about',
    label: 'adminConnectors.switch.off',
    done: 'adminConnectors.switch.off_done',
  },
  on: {
    operation: 'connector.enable',
    title: 'adminConnectors.switch.on_title',
    about: 'adminConnectors.switch.on_about',
    label: 'adminConnectors.switch.on',
    done: 'adminConnectors.switch.on_done',
  },
} as const;
export type Direction = keyof typeof kinds;

export function SwitchedNote({ to }: { to: Direction | null }) {
  const { t } = useWords();
  return to === null ? null : (
    <Note state={to === 'on' ? 'fair' : 'plain'} title={t(kinds[to].done)} told anchor="switched" />
  );
}

/** Give it the direction as its key: the two are different operations, each with its own form. */
export function Switch({
  detail,
  to,
  onDone,
}: {
  detail: Detail;
  to: Direction;
  /** The card goes with the state that it changed, so the page around it says what happened. */
  onDone: (to: Direction) => void;
}) {
  const { t } = useWords();
  const kind = kinds[to];
  const form = useForm(kind.operation, {
    initial: { connector_id: detail.id },
    refresh,
    onDone: () => onDone(to),
  });
  const reason = form.field('reason');
  const isEmpty = (reason.value ?? '').trim() === '';
  return (
    <Card title={t(kind.title)} level={3} anchor={`switch-${to}`}>
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t(kind.about)}
        </Text>
        <Field
          label={t('adminConnectors.switch.reason')}
          hint={t('adminConnectors.switch.reason_hint')}
          error={reason.error}
        >
          <Input
            value={reason.value ?? ''}
            onChange={reason.onChange}
            maxLength={1000}
            anchor="switch-reason"
          />
        </Field>
        <ActButton
          form={form}
          label={t(kind.label)}
          kind={to === 'off' ? 'danger' : 'ink'}
          anchor={`turn-${to}`}
          disabled={isEmpty}
          reason={isEmpty ? t('adminConnectors.switch.reason_first') : undefined}
        />
      </Col>
    </Card>
  );
}
