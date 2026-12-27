/** "Check now", for one connection or for all. */
import { ActAnswer } from '@superseo/screens/answer';
import { type ReadPages, useJobEnd } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { Announce, Text } from '@superseo/ui';

const { useAct } = screenHooks('Connections');

const refresh = ['connection.list', 'connection.get'] as const;

export function useCheck(list: ReadPages<DataOf<'main', 'connection.list'>>) {
  const act = useAct('connection.check');
  const asked = act.now.state === 'ok' ? act.now.data : null;
  const isOpen =
    asked?.connections.some(({ id }) => {
      const now = list.items.find((one) => one.id === id);
      return now !== undefined && (now.last_checked_at === null || now.last_checked_at < asked.asked_at);
    }) ?? false;
  return { act, ...useJobEnd(list, { since: asked?.asked_at ?? null, isOpen, refresh }) };
}

export type Check = ReturnType<typeof useCheck>;

export function CheckNote({ check, label }: { check: Check; label: string }) {
  const { t } = useWords();
  if (check.act.now.state !== 'ok') return <ActAnswer act={check.act} label={label} />;
  return (
    <Announce>
      <Text>
        {t(
          check.isLate
            ? 'connections.check_slow'
            : check.isWaiting
              ? 'connections.checking'
              : 'connections.checked',
        )}
      </Text>
    </Announce>
  );
}
