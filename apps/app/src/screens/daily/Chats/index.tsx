/** Chats: `/chats` and `/chats/:thread`. Chapter 18a section 8.8. */
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { Cols, MainAside, PageHead, Stack, useTheme } from '@superseo/ui';
import { Loaded, MayDo, Notes, ThreadFacts } from './parts/beside.tsx';
import { runEvents } from './parts/chats.ts';
import { ForTheOrchestrator, StartWith, useOpen, WhatTheyAsked } from './parts/start.tsx';
import { OpenThread } from './parts/thread.tsx';
import { Threads } from './parts/threads.tsx';

const { useRead, useReadPages, useParams } = screenHooks('Chats');

function ChatsPage() {
  const { t } = useWords();
  const [params] = useParams();
  const { width } = useTheme();
  const agents = useRead('agent.list', {}, { events: runEvents });
  const asked = useReadPages(
    'chat.thread_list',
    { opened_by: 'agent', whose: 'mine', limit: 10 },
    { events: runEvents },
  );
  const thread = useRead('chat.thread_get', params.thread == null ? null : { thread_id: params.thread }, {
    events: ['run.*', 'pause.*'],
  });
  const open = useOpen();
  const waiting = asked.hasMore ? 0 : asked.items.filter(({ answered_at }) => answered_at === null).length;
  const everyAgent = agents.state === 'ready' ? agents.data.items : [];
  const isOpen = params.thread != null;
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
