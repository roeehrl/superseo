/** "Check now", for one app or for all that hold a key. */
import { ActAnswer } from '@superseo/screens/answer';
import { type ReadPages, useJobEnd } from '@superseo/screens/data';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Announce, Text } from '@superseo/ui';
import { type ConnectorList, type Detail, isReady, refresh } from './connector.ts';

const { useAct } = screenHooks('AdminConnectors');

export function useCheck(list: ReadPages<ConnectorList>) {
  const act = useAct('connector.check', { refresh });
  const asked = act.now.state === 'ok' ? act.now.data : null;
  const isOpen =
    asked?.connectors.some(({ id }) => {
      const now = list.items.find((one) => one.id === id);
      return now !== undefined && (now.last_checked_at === null || now.last_checked_at < asked.asked_at);
    }) ?? false;
  const records = asked?.connectors.map(({ id }) => ({ kind: 'connector', id })) ?? [];
  return { act, ...useJobEnd({ since: asked?.asked_at ?? null, isOpen, records, refresh }) };
}
export type Check = ReturnType<typeof useCheck>;

/** A new key, and an app that is on again, have a check run by themselves: what it finds is read when it is there. */
export function useOwedCheck({ id, is_enabled, key, switched, last_checked_at }: Detail): void {
  const since = [key.set_at, switched?.at].reduce<string | null>(
    (latest, at) => (at == null || (latest !== null && latest >= at) ? latest : at),
    null,
  );
  useJobEnd({
    since,
    isOpen:
      is_enabled && isReady(key) && since !== null && (last_checked_at === null || last_checked_at < since),
    records: [{ kind: 'connector', id }],
    refresh,
  });
}

export function CheckNote({ check, label }: { check: Check; label: string }) {
  const { t } = useWords();
  if (check.act.now.state !== 'ok') return <ActAnswer act={check.act} label={label} />;
  return (
    <Announce>
      <Text>
        {t(
          check.isLate
            ? 'adminConnectors.check_slow'
            : check.isWaiting
              ? 'adminConnectors.checking'
              : 'adminConnectors.checked',
        )}
      </Text>
    </Announce>
  );
}
