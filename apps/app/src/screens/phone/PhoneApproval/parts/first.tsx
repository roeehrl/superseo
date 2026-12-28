/**
 * The Approvals tab, which names no request: it goes straight to the first that waits, and says so when none does.
 * Chapter 18b section 6.2.
 */
import { Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { PhonePage } from '@superseo/screens/shell';
import { useWalk } from '@superseo/screens/walk';
import { Button, Card, Empty, Text } from '@superseo/ui';
import { useEffect } from 'react';

const { useGo } = screenHooks('PhoneApproval');

export function First() {
  const { t } = useWords();
  const go = useGo();
  const engine = useEngine();
  const walk = useWalk('approvals', '');
  const next = walk?.next ?? null;
  useEffect(() => {
    if (next !== null) engine.go(next, { replace: true });
  }, [engine, next]);
  const isEmpty = walk?.read.state === 'ready' && next === null;
  if (walk === null) return null;
  return (
    <PhonePage title={t(isEmpty ? 'phoneApproval.none.title' : 'phoneApproval.title')}>
      <Reading read={walk.read}>
        {() =>
          next === null ? (
            <Card>
              <Empty
                icon="approve"
                anchor="nothing-waits"
                action={
                  <Button
                    label={t('phoneApproval.none.today')}
                    href={go.to('PhoneToday', {})}
                    anchor="to-today"
                  />
                }
              >
                {t('phoneApproval.none.about')}
              </Empty>
            </Card>
          ) : (
            <Text tone="dim">{t('phoneApproval.opening')}</Text>
          )
        }
      </Reading>
    </PhonePage>
  );
}
