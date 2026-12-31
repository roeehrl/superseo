/** Chats: `/chats` and `/chats/:thread`. Chapter 18a section 8.8. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { useCompanionHost } from '@superseo/screens/companion';
import { useEveryPage } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Cols, MainAside, PageHead, Stack, useTheme } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { Loaded, MayDo, Notes, ThreadFacts } from './parts/beside.tsx';
import { isWriting, runEvents, type Thread } from './parts/chats.ts';
import { ForTheOrchestrator, StartWith, useOpen, WhatTheyAsked } from './parts/start.tsx';
import { OpenThread } from './parts/thread.tsx';
import { Threads } from './parts/threads.tsx';

const { useRead, useReadPages, useParams } = screenHooks('Chats');

/** The thread, read again at each step of the runs that answer in it, which no event tells of. */
function useThread(id: string | null) {
  const [runs, setRuns] = useState<readonly { readonly kind: 'run'; readonly id: string }[]>([]);
  const read = useRead('chat.thread_get', id === null ? null : { thread_id: id }, {
    events: runEvents,
    records: runs,
  });
  const of: Thread['runs'] = read.state === 'ready' ? read.data.runs : [];
  const writing = of
    .filter(isWriting)
    .map((run) => run.id)
    .join(' ');
  useEffect(() => {
    setRuns(writing === '' ? [] : writing.split(' ').map((run) => ({ kind: 'run', id: run })));
  }, [writing]);
  return read;
}

function ChatsPage() {
  useCompanionHost('page', true);
  const { t } = useWords();
  const [params] = useParams();
  const { width } = useTheme();
  const agents = useRead('agent.list', {}, { events: runEvents });
  const asked = useReadPages(
    'chat.thread_list',
    { opened_by: 'agent', whose: 'mine', limit: 50 },
    { events: runEvents },
  );
  const recent = useReadPages('chat.thread_list', { limit: 20 }, { events: runEvents });
  const defaultThreadId =
    params.thread ?? (width === 'wide' ? (recent.items[0]?.id ?? asked.items[0]?.id ?? null) : null);
  const thread = useThread(defaultThreadId);
  const open = useOpen();
  const waiting = !useEveryPage(asked)
    ? 0
    : asked.items.filter(({ answered_at }) => answered_at === null).length;
  const everyAgent = agents.state === 'ready' ? agents.data.items : [];
  const isOpen = defaultThreadId != null;
  const threads = <Threads agents={everyAgent} />;
  return (
    <Stack gap={24}>
      <PageHead
        title={waiting === 0 ? t('chats.title') : t('chats.title.asked', { count: waiting })}
        sub={t('chats.sub')}
        actions={
          <ActButton
            act={open}
            input={params.agent == null ? { agent_type: 'orchestrator' } : { agent_id: params.agent }}
            label={t('chats.new')}
            icon="plus"
            kind="ink"
            anchor="new-thread"
            elsewhere
          />
        }
      />
      <ActAnswer act={open} label={t('chats.new')} />
      {isOpen ? (
        <Reading read={thread}>
          {(data) => (
            <MainAside
              aside={
                <Stack>
                  {width === 'phone' ? null : threads}
                  <Loaded thread={data} />
                  <Notes key={data.id} thread={data} />
                  <MayDo productId={data.product?.id} />
                  <ThreadFacts thread={data} />
                </Stack>
              }
            >
              <Stack>
                <OpenThread key={data.id} thread={data} agents={agents} />
                {width === 'phone' ? null : (
                  <Cols min={280}>
                    <ForTheOrchestrator agents={agents} />
                    <StartWith agents={agents} />
                    <WhatTheyAsked asked={asked} />
                  </Cols>
                )}
              </Stack>
            </MainAside>
          )}
        </Reading>
      ) : (
        <Cols min={340}>
          {threads}
          <Stack>
            <StartWith agents={agents} />
            <WhatTheyAsked asked={asked} />
          </Stack>
          <Stack>
            <ForTheOrchestrator agents={agents} />
            <MayDo productId={undefined} />
          </Stack>
        </Cols>
      )}
    </Stack>
  );
}

export default defineScreen('Chats', { Component: ChatsPage, title: (t) => t('screen.Chats') });
