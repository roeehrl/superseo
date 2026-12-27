/** What a Member and a Viewer see: the calls of their own agent logins (chapter 18b section 4.4, Who). */
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Card, Note, PageHead, Row, Stack } from '@superseo/ui';
import { useMemo } from 'react';
import { OutcomeChoice, RangeChoice } from './bar.tsx';
import { CodingAgentCalls } from './calls.tsx';
import { outcomeOf, rangeOf } from './filter.ts';

const { useParams, useGo } = screenHooks('AccessLog');

export function OwnCalls() {
  const { t, format } = useWords();
  const { clock, cache } = useEngine();
  const go = useGo();
  const [params] = useParams();
  const range = rangeOf(params.range);
  const from = useMemo(() => new Date(clock.now().getTime() - range.long), [clock, range]);
  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('accessLog.eyebrow', { from: format.dateTime(from) })}
        title={t('accessLog.own.title')}
        sub={t('accessLog.own.sub')}
        actions={
          <>
            <Button
              label={t('accessLog.catalog')}
              icon="list"
              anchor="to-catalog"
              href={go.to('Operations')}
            />
            <Button
              label={t('accessLog.again')}
              icon="refresh"
              anchor="read-again"
              onPress={() => cache.refresh(['mcp.call_list'])}
            />
          </>
        }
      />
      <Note state="plain" icon="lock" title={t('accessLog.own.needs_admin')} anchor="needs-admin" />
      <Card body="tight" label={t('accessLog.filter.label')}>
        <Row wrap gap={12}>
          <RangeChoice />
          <OutcomeChoice whole={null} />
        </Row>
      </Card>
      <CodingAgentCalls
        from={from.toISOString()}
        actor={null}
        outcome={outcomeOf(params.outcome)}
        operation={null}
        events={['login.*']}
        isOwn
      />
    </Stack>
  );
}
