/** Operations: `/operations`. Chapter 18b section 5.1. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Button, MainAside, Note, PageHead, Row, Segments, Stack } from '@superseo/ui';
import { useState } from 'react';
import { Board } from './parts/board.tsx';
import { Clock } from './parts/clock.tsx';
import { Depth, Figures, rangeWords } from './parts/depth.tsx';
import { Jobs } from './parts/jobs.tsx';
import { Notices, ReachedNobody } from './parts/notices.tsx';
import { OneJob } from './parts/one.tsx';
import type { Job, Notifier, Stats, SwitchState, Workers } from './parts/operations.ts';
import { knownOrganizations } from './parts/organizations.tsx';
import { Queues } from './parts/queues.tsx';
import { Switches } from './parts/switches.tsx';
import { WorkersCard } from './parts/workers.tsx';

const { useRead, useReadPages, useParams } = screenHooks('AdminOperations');

/** What matters most first: what is stopped, whom no notice reached, and then whether the work gets done. */
function useTitle(
  stats: Stats | null,
  switches: readonly SwitchState[] | null,
  workers: Workers | null,
  notifier: Notifier | null,
): string {
  const { t, format } = useWords();
  if (stats === null || switches === null || workers === null || notifier === null)
    return t('screen.AdminOperations');
  const isOn = (key: string) => switches.some((one) => one.key === key && (one.is_on || one.hard_off));
  const agents = switches.filter(({ key, is_on }) => key === 'kill.org_agents' && is_on).length;
  const unreached = notifier.reached_nobody.filter(({ looked_at }) => looked_at === null).length;
  const over = stats.queues.filter((queue) => queue.over !== null).map(({ queue }) => queue);
  const said = [
    ...(isOn('kill.outbound') ? [t('adminOperations.title.sending')] : []),
    ...(isOn('kill.browser') ? [t('adminOperations.title.browser')] : []),
    ...(agents === 0 ? [] : [t('adminOperations.title.agents', { count: agents })]),
    ...(unreached === 0 ? [] : [t('adminOperations.title.unreached', { count: unreached })]),
    ...(workers.workers.some(({ health }) => health !== 'silent')
      ? []
      : [t('adminOperations.title.no_worker')]),
    ...(over.length === 0
      ? []
      : [t('adminOperations.title.over', { count: over.length, queues: format.list(over) })]),
    ...(stats.total.is_over ? [t('adminOperations.title.deep')] : []),
  ];
  return said.length === 0
    ? t('adminOperations.title.fine', { count: stats.queues.length })
    : said.slice(0, 2).join(' ');
}

function AdminOperations() {
  const { t, format } = useWords();
  const [params, setParams] = useParams();
  // The platform has no event for its jobs, its workers and its schedules. An act reads them again, and Refresh does.
  const stats = useRead('job.stats', { range: params.range }, { events: [] });
  const list = useReadPages(
    'job.list',
    {
      limit: 25,
      ...(params.state === 'all' ? {} : { state: params.state }),
      // A queue that no release has is refused by the server, in its words.
      ...(params.queue === null ? {} : { queue: params.queue as Job['queue'] }),
      ...(params.org === null ? {} : { org_id: params.org }),
    },
    { events: [] },
  );
  const kills = useRead('kill.list', {}, { events: ['pause.*'] });
  const workers = useRead('worker.list', {}, { events: [] });
  const schedules = useRead('job.schedule_list', {}, { events: [] });
  const [open, setOpen] = useState<Pick<Job, 'id' | 'org_id' | 'kind'> | null>(null);
  const [gone, setGone] = useState<string | null>(null);

  const notifier = list.beside?.notifier ?? null;
  const title = useTitle(stats.data ?? null, kills.data?.switches ?? null, workers.data ?? null, notifier);
  const organizations = knownOrganizations({
    jobs: list.items,
    notifier,
    switches: kills.data?.switches ?? [],
    workers: workers.data?.workers ?? [],
  });
  const refresh = () => {
    for (const read of [stats, list, kills, workers, schedules]) read.retry();
  };

  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={
          stats.data == null
            ? t('adminOperations.eyebrow')
            : t('adminOperations.eyebrow_at', { at: format.dateTime(stats.data.until) })
        }
        title={title}
        sub={t('adminOperations.sub')}
        actions={
          <Row wrap gap={8} align="end">
            <Segments
              label={t('adminOperations.range.label')}
              value={params.range}
              onChange={(range) => setParams({ range })}
              options={(['1h', '24h', '7d'] as const).map((value) => ({
                value,
                label: t(rangeWords[value]),
                anchor: `range-${value}`,
              }))}
            />
            <Button label={t('adminOperations.refresh')} icon="refresh" anchor="refresh" onPress={refresh} />
          </Row>
        }
      />
      {stats.data == null || kills.data == null || workers.data == null ? null : (
        <Board stats={stats.data} switches={kills.data.switches} workers={workers.data.workers} />
      )}
      <Reading read={stats}>{(data) => <Figures stats={data} />}</Reading>
      <MainAside
        width="wide"
        aside={
          <Stack>
            <Reading read={kills}>
              {({ switches }) => <Switches switches={switches} organizations={organizations} />}
            </Reading>
            <Reading read={workers}>{(data) => <WorkersCard data={data} />}</Reading>
          </Stack>
        }
      >
        <Stack>
          <Reading read={stats}>
            {(data) => (
              <Stack>
                <Depth stats={data} />
                <Queues stats={data} chosen={params.queue} />
              </Stack>
            )}
          </Reading>
          {notifier === null ? null : <ReachedNobody notices={notifier.reached_nobody} />}
          {gone === null ? null : (
            <Note
              state="fair"
              title={t('adminOperations.cancel.done', { kind: gone })}
              told
              anchor="cancelled"
            />
          )}
          <Jobs list={list} organizations={organizations} onOpen={setOpen} />
        </Stack>
      </MainAside>
      {notifier === null ? null : <Notices notifier={notifier} />}
      <Reading read={schedules}>{(data) => <Clock schedules={data.schedules} />}</Reading>
      {open === null ? null : (
        <OneJob
          key={open.id}
          job={open}
          onClose={() => setOpen(null)}
          onGone={(kind) => {
            setOpen(null);
            setGone(kind);
          }}
        />
      )}
    </Stack>
  );
}

export default defineScreen('AdminOperations', {
  Component: AdminOperations,
  title: (t) => t('screen.AdminOperations'),
});
