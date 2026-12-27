/** The access log: `/settings/access-log`. Chapter 18b section 4.4. */
import { Reading } from '@superseo/screens/answer';
import type { EventPattern } from '@superseo/screens/data';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Button, Cols, PageHead, Stack } from '@superseo/ui';
import { useMemo } from 'react';
import { Filter } from './parts/bar.tsx';
import { CodingAgentCalls } from './parts/calls.tsx';
import { WhoDidWhat } from './parts/changes.tsx';
import { ExportLog } from './parts/export.tsx';
import { actorOf, auditOf, outcomeOf, rangeOf } from './parts/filter.ts';
import { OneRow } from './parts/one.tsx';
import { WhatWasRead } from './parts/reads.tsx';
import { SupportSession, SupportSessions } from './parts/support.tsx';
import { AtWork } from './parts/work.tsx';

const { useRead, useReadPages, useParams, useGo } = screenHooks('AccessLog');

/**
 * A row of a log has no event of its own. These are what the log is opened to watch: a yes or a no, what left by
 * itself, a decision without a person, and a login. For the rest there is "Read it again".
 */
const events = [
  'approval.*',
  'standing.*',
  'decision.*',
  'login.*',
  'handoff.*',
] as const satisfies readonly EventPattern[];

function AccessLog() {
  const { t, format } = useWords();
  const { clock } = useEngine();
  const go = useGo();
  const [params] = useParams();
  const range = rangeOf(params.range);
  // It stays while the page is open, so that a row does not go from under the eye of whoever reads it.
  const from = useMemo(() => new Date(clock.now().getTime() - range.long), [clock, range]);
  const since = from.toISOString();
  const actor = actorOf(params.actor);
  const outcome = outcomeOf(params.outcome);

  const whole = useRead('org.audit_list', { from: since, limit: 1, with_activity: true }, { events });
  const changes = useReadPages(
    'org.audit_list',
    {
      from: since,
      limit: 20,
      with_activity: true,
      ...auditOf(actor),
      ...(outcome === null ? {} : { outcome }),
    },
    { events, hold: params.call !== null },
  );
  const support = useRead('org.access_list', { from: since, kind: 'support_session', limit: 1 }, { events });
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
            <Button label={t('accessLog.catalog')} anchor="to-catalog" href={go.to('Operations')} />
            <Button
              label={t('accessLog.again')}
              anchor="read-again"
              onPress={() => {
                whole.retry();
                changes.retry();
                support.retry();
              }}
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
      <Reading read={whole}>
        {({ activity: counted }) =>
          counted === null || whole.readAt === null ? null : (
            <AtWork activity={counted} range={range} from={from} readAt={whole.readAt} />
          )
        }
      </Reading>
      <Filter whole={activity} matching={changes.beside?.activity?.total ?? null} />
      <WhoDidWhat changes={changes} isFiltered={actor !== null || outcome !== null} />
      <CodingAgentCalls from={since} actor={actor} outcome={outcome} events={events} />
      <Cols min={420}>
        <WhatWasRead from={since} actor={actor} events={events} />
        <Reading read={support}>
          {({ support_sessions }) => <SupportSessions sessions={support_sessions} />}
        </Reading>
      </Cols>
      <OneRow />
    </Stack>
  );
}

export default defineScreen('AccessLog', { Component: AccessLog, title: (t) => t('screen.AccessLog') });
