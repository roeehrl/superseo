/** The filter: a range, who acted and the outcome. All three are in the address. */
import { screenHooks, useWords } from '@superseo/screens/define';
import { Button, Card, Row, Segments, Stack, Text } from '@superseo/ui';
import {
  type Activity,
  type Actor,
  actorOf,
  actorText,
  callerKinds,
  kindWords,
  outcomeOf,
  outcomes,
  outcomeWords,
  rangeOf,
  ranges,
} from './filter.ts';

const { useParams } = screenHooks('AccessLog');

const any = '';
const oneOf = {
  member: 'accessLog.actor.one_member',
  login: 'accessLog.actor.one_login',
  type: 'accessLog.actor.one_type',
  run: 'accessLog.actor.one_run',
} as const satisfies Record<Exclude<Actor['by'], 'kind'>, string>;

/** `whole` counts the range whatever the filter is, and `matching` what the filter leaves of it. */
export function Filter({ whole, matching }: { whole: Activity | null; matching: number | null }) {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  const actor = actorOf(params.actor);
  const outcome = outcomeOf(params.outcome);
  const byKind = (kind: string) =>
    whole === null ? undefined : format.number(whole.by_caller.find((one) => one.kind === kind)?.count ?? 0);
  const byOutcome = (key: string) =>
    whole === null
      ? undefined
      : format.number(whole.by_outcome.find((one) => one.outcome === key)?.count ?? 0);
  const total = whole === null ? undefined : format.number(whole.total);
  return (
    <Card body="tight" label={t('accessLog.filter.label')}>
      <Stack gap={12}>
        <Row wrap gap={12}>
          <Segments
            label={t('accessLog.filter.range')}
            anchor="range"
            value={rangeOf(params.range).key}
            onChange={(range) => setParams({ range })}
            options={ranges.map(({ key, words }) => ({ value: key, label: t(words) }))}
          />
          <Segments
            label={t('accessLog.filter.actor')}
            anchor="actor"
            value={actor === null ? any : actorText(actor)}
            onChange={(value) => setParams({ actor: value === any ? null : value })}
            options={[
              { value: any, label: t('accessLog.actor.everyone'), count: total },
              ...callerKinds.map((kind) => ({ value: kind, label: t(kindWords[kind]), count: byKind(kind) })),
              ...(actor === null || actor.by === 'kind'
                ? []
                : [{ value: actorText(actor), label: t(oneOf[actor.by]) }]),
            ]}
          />
          <Segments
            label={t('accessLog.filter.outcome')}
            anchor="outcome"
            value={outcome ?? any}
            onChange={(value) => setParams({ outcome: value === any ? null : value })}
            options={[
              { value: any, label: t('accessLog.outcome.any') },
              ...outcomes.map((key) => ({ value: key, label: t(outcomeWords[key]), count: byOutcome(key) })),
            ]}
          />
        </Row>
        {actor === null && outcome === null ? null : (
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
              onPress={() => setParams({ actor: null, outcome: null })}
            />
          </Row>
        )}
      </Stack>
    </Card>
  );
}
