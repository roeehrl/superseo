/** Where a provider charges for what is read: the budget of the month, what is spent of it, and how to change it. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { screenHooks, useEngine, useHold, useWords } from '@superseo/screens/define';
import { Button, Card, Cols, Field, Input, Modal, Progress, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import type { Connection } from './connection.ts';

const { useRead, useAct } = screenHooks('Connections');

type Budgeted = Connection & { readonly read_budget: NonNullable<Connection['read_budget']> };

const micros = 1_000_000;
/** Dollars with two places at the most. Anything else is null. */
const amountOf = (text: string): number | null =>
  /^\d{1,7}(\.\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text) * micros) : null;

function ReadBudget({ connection }: { connection: Budgeted }) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const { read_budget: budget, provider_name: name, id } = connection;
  const whyNot = useWhyNot('budget.set');
  const set = useAct('budget.set', {
    refresh: ['connection.list', 'budget.get'],
    onDone: () => setTyped(null),
  });
  const [typed, setTyped] = useState<string | null>(null);
  const dialogOpen = typed !== null && set.now.state !== 'asks';
  useHold('dirty', typed !== null);
  useHold('dialog', dialogOpen);
  const all = useRead('budget.get', {}, { events: ['budget.warned', 'budget.spent'] });
  const own =
    all.state === 'ready'
      ? all.data.budgets.find(({ subject, subject_id }) => subject === 'connection' && subject_id === id)
      : undefined;
  const day = format.day(budget.starts_again_at);
  const amount = amountOf(typed ?? '');
  const isUnsetZeroCap = budget.amount_micros === 0 && budget.spent_micros === 0;
  const spent = t('connections.budget.of', {
    spent: format.money(budget.spent_micros),
    amount: format.money(budget.amount_micros),
  });
  return (
    <Card anchor={`budget-${id}`} label={t('connections.budget.title', { name })}>
      <Cols min={280}>
        <Stack gap={8}>
          <Text weight={600}>{t('connections.budget.title', { name })}</Text>
          <Text size="small" tone={isUnsetZeroCap ? 'dim' : budget.is_spent ? 'foul' : 'dim'}>
            {isUnsetZeroCap
              ? t('connections.budget.unset_zero')
              : t(budget.is_spent ? 'connections.budget.spent_out' : 'connections.budget.about', { day })}
          </Text>
          <ActAnswer
            act={set}
            label={t('connections.budget.change')}
            done={t('connections.budget.changed')}
          />
        </Stack>
        <Stack gap={8}>
          <Row justify="spread">
            <Text size="small" weight={600}>
              {t('connections.budget.reads')}
            </Text>
            <Text size="small" face="mono">
              {spent}
            </Text>
          </Row>
          <Progress
            label={t('connections.budget.reads')}
            share={
              isUnsetZeroCap ? 0 : budget.amount_micros === 0 ? 1 : budget.spent_micros / budget.amount_micros
            }
            value={spent}
            state={isUnsetZeroCap ? 'watch' : budget.is_spent ? 'foul' : 'sea'}
          />
          {budget.is_default || own !== undefined ? (
            <Text size="tiny" tone="faint">
              {own === undefined
                ? t('connections.budget.default')
                : t('connections.budget.pace', { amount: format.money(own.pace_micros) })}
            </Text>
          ) : null}
          <Row>
            <Button
              label={t('connections.budget.change')}
              size="small"
              anchor={`change-budget-${id}`}
              disabled={whyNot !== null}
              reason={whyNot ?? undefined}
              onPress={() => setTyped(String(budget.amount_micros / micros))}
            />
          </Row>
        </Stack>
      </Cols>
      <Modal
        // The question of the act takes its place, so that one dialog is open at a time.
        open={dialogOpen}
        title={t('connections.budget.change')}
        size="small"
        closeLabel={words('answer.close')}
        onClose={() => {
          set.close();
          setTyped(null);
        }}
        footer={
          <ActButton
            act={set}
            elsewhere
            input={{
              subject: 'connection',
              subject_id: id,
              period: 'month',
              amount_micros: amount ?? budget.amount_micros,
            }}
            label={t('connections.budget.change')}
            kind="ink"
            anchor="save-budget"
            disabled={amount === null}
          />
        }
      >
        <Field
          label={t('connections.budget.amount')}
          error={amount === null ? t('connections.budget.wrong') : undefined}
        >
          <Input value={typed ?? ''} onChange={setTyped} anchor="budget-amount" maxLength={12} />
        </Field>
      </Modal>
    </Card>
  );
}

export const ReadBudgets = ({ connections }: { connections: readonly Connection[] }) =>
  connections
    .filter((one): one is Budgeted => one.read_budget !== null)
    .map((connection) => <ReadBudget key={connection.id} connection={connection} />);
