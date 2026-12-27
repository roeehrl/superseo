/** What narrows the log: a range, who acted, the outcome and one operation. */
import { mainOperations } from '@superseo/api-contract/registry';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Col, Input, Row, Segments, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import {
  type Activity,
  type Actor,
  actorOf,
  actorText,
  chips,
  outcomeOf,
  outcomes,
  outcomeWords,
  rangeOf,
  ranges,
} from './filter.ts';

const { useParams } = screenHooks('AccessLog');

const any = '';
const oneOf = {
  kind: 'accessLog.actor.job',
  member: 'accessLog.actor.one_member',
  login: 'accessLog.actor.one_login',
  type: 'accessLog.actor.one_type',
  run: 'accessLog.actor.one_run',
} as const satisfies Record<Actor['by'], string>;

export function RangeChoice() {
  const { t } = useWords();
  const [params, setParams] = useParams();
  return (
    <Segments
      label={t('accessLog.filter.range')}
      anchor="range"
      value={rangeOf(params.range).key}
      onChange={(range) => setParams({ range })}
      options={ranges.map(({ key, words }) => ({ value: key, label: t(words) }))}
    />
  );
}

export function OutcomeChoice({ whole }: { whole: Activity | null }) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const countOf = (key: string) =>
    whole === null
      ? undefined
      : format.number(whole.by_outcome.find((one) => one.outcome === key)?.count ?? 0);
  return (
    <Segments
      label={t('accessLog.filter.outcome')}
      anchor="outcome"
      value={outcomeOf(params.outcome) ?? any}
      onChange={(value) => setParams({ outcome: value === any ? null : value })}
      options={[
        { value: any, label: t('accessLog.outcome.any') },
        ...outcomes.map((key) => ({ value: key, label: t(outcomeWords[key]), count: countOf(key) })),
      ]}
    />
  );
}

const names: readonly string[] = mainOperations.map(({ name }) => name);
/** As many as are read at a glance. */
const offered = 6;

/** One operation by its whole name: the server compares it so. Until the name is whole, those that hold it are offered. */
function OperationChoice({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (name: string | null) => void;
}) {
  const { t } = useWords();
  const [typed, setTyped] = useState(value ?? '');
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    // Cleared from elsewhere. What is being typed is no name yet, and stays.
    if (value !== null || seen === typed) setTyped(value ?? '');
  }
  const text = typed.trim().toLowerCase();
  const found = text === '' || value !== null ? [] : names.filter((name) => name.includes(text));
  return (
    <Col grow gap={6}>
      <Input
        label={t('accessLog.filter.operation')}
        placeholder={t('accessLog.filter.operation_such')}
        type="search"
        icon="search"
        mono
        value={typed}
        maxLength={100}
        anchor="operation"
        onChange={(now) => {
          setTyped(now);
          const name = now.trim().toLowerCase();
          onChange(names.includes(name) ? name : null);
        }}
        // A log may name what this app has no line of, such as an operation that is gone.
        onSubmit={() => onChange(text === '' ? null : text)}
      />
      {text === '' || value !== null ? null : found.length === 0 ? (
        <Text size="small" tone="dim" anchor="no-such-operation">
          {t('accessLog.filter.no_operation')}
        </Text>
      ) : (
        <Row wrap gap={4}>
          {found.slice(0, offered).map((name) => (
            <Button key={name} label={name} size="small" kind="ghost" onPress={() => onChange(name)} />
          ))}
          {found.length <= offered ? null : (
            <Text size="small" tone="faint">
              {t('accessLog.filter.more_operations', { count: found.length - offered })}
            </Text>
          )}
        </Row>
      )}
    </Col>
  );
}

/** `whole` counts the range whatever the filter is, and `matching` what the filter leaves of it. */
export function Filter({
  whole,
  matching,
  operation,
  onOperation,
}: {
  whole: Activity | null;
  matching: number | null;
  operation: string | null;
  onOperation: (name: string | null) => void;
}) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const actor = actorOf(params.actor);
  const countOf = (kinds: readonly string[]) =>
    whole === null
      ? undefined
      : format.number(
          whole.by_caller.reduce((sum, { kind, count }) => (kinds.includes(kind) ? sum + count : sum), 0),
        );
  const total = whole === null ? undefined : format.number(whole.total);
  const isChip = actor?.by === 'kind' && chips.some(({ value }) => value === actor.value);
  return (
    <Card body="tight" label={t('accessLog.filter.label')}>
      <Stack gap={12}>
        <Row wrap gap={12} align="start">
          <Segments
            label={t('accessLog.filter.actor')}
            anchor="actor"
            value={actor === null ? any : actorText(actor)}
            onChange={(value) => setParams({ actor: value === any ? null : value })}
            options={[
              { value: any, label: t('accessLog.actor.everyone'), count: total },
              ...chips.map(({ value, words, kinds }) => ({ value, label: t(words), count: countOf(kinds) })),
              ...(actor === null || isChip ? [] : [{ value: actorText(actor), label: t(oneOf[actor.by]) }]),
            ]}
          />
          <OutcomeChoice whole={whole} />
          <OperationChoice value={operation} onChange={onOperation} />
        </Row>
        {actor === null && outcomeOf(params.outcome) === null && operation === null ? null : (
          <Row wrap gap={8}>
            {matching === null || total === undefined ? null : (
              <Text size="small" tone="dim" anchor="shown">
                {t('accessLog.filter.shown', { shown: format.number(matching), total })}
              </Text>
            )}
            <Button
              label={t('accessLog.filter.clear')}
              size="small"
              kind="ghost"
              icon="x"
              anchor="clear"
              onPress={() => {
                onOperation(null);
                setParams({ actor: null, outcome: null });
              }}
            />
          </Row>
        )}
      </Stack>
    </Card>
  );
}
