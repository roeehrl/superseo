/** The access log: `/settings/access-log`. Chapter 18b section 4.4. */
import { Reading } from '@superseo/screens/answer';
import type { EventPattern } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Cols, PageHead, Stack } from '@superseo/ui';
import { useMemo, useState } from 'react';
import { Filter } from './parts/bar.tsx';
import { CodingAgentCalls } from './parts/calls.tsx';
import { WhoDidWhat } from './parts/changes.tsx';
import { ExportLog } from './parts/export.tsx';
import { actorOf, byActor, outcomeOf, rangeOf } from './parts/filter.ts';
import { OneRow } from './parts/one.tsx';
import { OwnCalls } from './parts/own.tsx';
import { WhatWasRead } from './parts/reads.tsx';
import { SupportSession, SupportSessions } from './parts/support.tsx';
import { AtWork } from './parts/work.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('AccessLog');

/**
 * A row of a log has no event of its own (chapter 21). A change that succeeded wrote one with the same transaction, so
 * these are the groups of what people and agents change. A refusal, a question before a change and a support session
 * tell nothing, and for them there is "Read it again".
 */
const events = [
  'approval.*',
  'standing.*',
  'decision.*',
  'login.*',
  'handoff.*',
  'draft.*',
  'task.*',
  'lead.*',
  'plan_item.*',
  'placement.*',
  'connection.*',
  'run.*',
] as const satisfies readonly EventPattern[];
/** Every reading of this page, the cards' own among them. */
const logs = ['org.audit_list', 'org.access_list', 'mcp.call_list'] as const;

function AccessLog() {
  const { t, format } = useWords();
  const { clock, cache } = useEngine();
  const go = useGo();
  const [params] = useParams();
  const range = rangeOf(params.range);
  // It stays while the page is open, so that a row does not go from under the eye of whoever reads it.
  const from = useMemo(() => new Date(clock.now().getTime() - range.long), [clock, range]);
  const since = from.toISOString();
  const actor = actorOf(params.actor);
  const outcome = outcomeOf(params.outcome);
  // The address of the screen has no word for it (18b section 4.4), so it lasts as long as the page.
  const [operation, setOperation] = useState<string | null>(null);

  const whole = useRead('org.audit_list', { from: since, limit: 1, with_activity: true }, { events });
  const changes = useReadPages(
    'org.audit_list',
    {
      from: since,
      limit: 20,
      with_activity: true,
      ...byActor(actor),
      ...(outcome === null ? {} : { outcome }),
      ...(operation === null ? {} : { operation }),
    },
    { events, hold: params.call !== null },
  );
  const support = useRead('org.access_list', { from: since, kind: 'support_session', limit: 1 }, { events });
  // Whatever the filter is: who was at work is of the whole range.
  const calls = useRead('mcp.call_list', { from: since, limit: 1 }, { events });
  const activity = whole.data?.activity ?? null;
  const refused = activity?.by_outcome.find((one) => one.outcome === 'refused')?.count ?? 0;
  const sessions = support.data?.support_sessions ?? [];

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={t('accessLog.eyebrow', { from: format.dateTime(from) })}
        title={
          activity === null
            ? t('screen.AccessLog')
            : `${t('accessLog.title.rows', { count: activity.total })} ${
                refused === 0
                  ? t('accessLog.title.none_refused')
                  : t('accessLog.title.refused', { count: refused })
              }`
        }
        sub={t('accessLog.sub')}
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
              onPress={() => cache.refresh(logs)}
            />
            <ExportLog from={from} />
          </>
        }
      />
      {sessions
        .filter(({ is_open }) => is_open)
        .map((session) => (
          <SupportSession key={session.id} session={session} level={2} />
        ))}
      <AtWork logs={{ audit: whole, calls, reads: support }} range={range} from={from} />
      <Filter
        whole={activity}
        matching={changes.beside?.activity?.total ?? null}
        operation={operation}
        onOperation={setOperation}
      />
      <WhoDidWhat changes={changes} isFiltered={actor !== null || outcome !== null || operation !== null} />
      <CodingAgentCalls from={since} actor={actor} outcome={outcome} operation={operation} events={events} />
      <Cols min={420}>
        <WhatWasRead
          from={since}
          actor={actor}
          isNarrowed={outcome !== null || operation !== null}
          events={events}
        />
        <Reading read={support}>
          {({ support_sessions }) => <SupportSessions sessions={support_sessions} />}
        </Reading>
      </Cols>
      <OneRow />
    </Stack>
  );
}

export default defineScreen('AccessLog', {
  Component: AccessLog,
  Below: OwnCalls,
  title: (t) => t('screen.AccessLog'),
});
