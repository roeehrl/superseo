/** Brief: `/briefs/:draft`. Chapter 18a section 8.5. */
import { textTierWord } from '@superseo/i18n';
import { ActAnswer, ActButton, Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useHold, useWords } from '@superseo/screens/define';
import { RouteMark, TierMark } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import { WalkEnd } from '@superseo/screens/walk';
import {
  Cols,
  Link,
  MainAside,
  Note,
  PageHead,
  ProductDot,
  productColor,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import { useCallback, useEffect, useState } from 'react';
import { type Draft, isOpen, newestOf, noonOf, pointsOf, type Task } from './parts/brief.ts';
import { FactsToUse } from './parts/facts.tsx';
import { Gates } from './parts/gates.tsx';
import { Optional, Structure, WhatNotToDo, WhenToPost, WhyNoDraft } from './parts/place.tsx';
import { canPost, PostIt, WhatHappensAfter } from './parts/post.tsx';
import { isWritten, nothingWritten, YourWords } from './parts/words.tsx';

const { useRead, useAct, useParams, useGo } = screenHooks('Brief');

const taskTitles = {
  scheduled: 'brief.title.open',
  preparing: 'brief.title.open',
  needs_person: 'brief.title.open',
  sending: 'brief.title.open',
  held: 'brief.title.held',
  done: 'brief.title.done',
  skipped: 'brief.title.skipped',
  not_posted: 'brief.title.not_posted',
  cancelled: 'brief.title.cancelled',
} as const satisfies Record<Task['state'], string>;

function titleOf(draft: Draft, task: Task | null) {
  if (draft.state === 'drafting' && newestOf(draft) === null) return 'brief.title.drafting';
  if (draft.state === 'discarded') return 'brief.title.discarded';
  if (task !== null) return taskTitles[task.state];
  return draft.state === 'sent' ? 'brief.title.done' : 'brief.title.open';
}

const closedLooks = {
  not_posted: ['brief.state.not_posted', 'brief.state.not_posted_about'],
  skipped: ['brief.state.skipped', 'brief.optional.about'],
  cancelled: ['brief.state.cancelled', 'brief.optional.about'],
} as const;

/** What holds it, or what became of it. */
function TaskState({ task }: { task: Task }) {
  const { t, format } = useWords();
  const go = useGo();
  const { state, held_reason, gates_unmet, closed_reason, completed } = task;
  if (state === 'done')
    return (
      <Note state="fair" title={t('brief.state.done')} anchor="state-done">
        <Stack gap={4}>
          {completed === null ? null : (
            <Text>
              {t('brief.state.done_by', {
                name: completed.by?.name ?? t('brief.title.done'),
                at: format.dateTime(completed.at),
              })}
            </Text>
          )}
          <Link href={go.to('Placements')}>{t('brief.state.placements')}</Link>
        </Stack>
      </Note>
    );
  if (state === 'not_posted' || state === 'skipped' || state === 'cancelled') {
    const [title, about] = closedLooks[state];
    return (
      <Note title={t(title)} anchor="state-closed">
        <Stack gap={4}>
          {closed_reason === null ? null : <Text>{closed_reason}</Text>}
          <Text>{t(about)}</Text>
          {state === 'not_posted' ? (
            <Link href={go.to('Calendar', {})}>{t('brief.when.calendar')}</Link>
          ) : null}
        </Stack>
      </Note>
    );
  }
  if (state !== 'held') return null;
  return (
    <Note state="watch" title={t('brief.state.held')} anchor="state-held">
      <Stack gap={4}>
        {held_reason === null ? null : <Text>{held_reason}</Text>}
        {gates_unmet === 0 ? null : <Text>{t('brief.state.gates', { count: gates_unmet })}</Text>}
        <Text>{t('brief.state.held_about')}</Text>
      </Stack>
    </Note>
  );
}

function useDiscuss() {
  const go = useGo();
  return useAct('chat.thread_open', { onDone: ({ thread_id }) => go('Chats', { thread: thread_id }) });
}

function OneBrief({ draft, task }: { draft: Draft; task: Task | null }) {
  const { t, locale } = useWords();
  const go = useGo();
  const [written, setWritten] = useState(nothingWritten);
  const [checkBlocked, setCheckBlocked] = useState<string | null>(null);
  const handleCheckBlocked = useCallback((reason: string | null) => setCheckBlocked(reason), []);
  // Where the page goes once it is posted or skipped. It goes after the words are let go, so that nothing asks.
  const [ended, setEnded] = useState<{ readonly placement: string | null } | null>(null);
  useHold('dirty', isWritten(written));
  useEffect(() => {
    if (ended === null) return;
    if (ended.placement === null) go('Main');
    else go('Placements', { placement: ended.placement });
  }, [ended, go]);
  const read = useRead('venue.get', { venue_id: draft.venue_id }, { events: ['venue.*'] });
  const venue = read.state === 'ready' ? read.data : null;
  const version = newestOf(draft);
  const points = pointsOf(version);
  const canWrite = canPost(task) && draft.state !== 'discarded' && draft.state !== 'sent';
  return (
    <Stack>
      {task !== null && isOpen(task) && task.state !== 'held' ? (
        <Optional venue={venue} />
      ) : (
        <Cols min={340}>
          {task === null ? (
            <Note anchor="state-no-task">{t('brief.state.no_task')}</Note>
          ) : (
            <TaskState task={task} />
          )}
          <Optional venue={venue} />
        </Cols>
      )}
      {task === null ? null : <Gates task={task} named={points.gates} />}
      <MainAside
        width="wide"
        aside={
          <Stack>
            <FactsToUse productId={draft.product_id} version={version} />
            <WhenToPost points={points} task={task} />
            <WhatNotToDo points={points} read={read} />
            <WhyNoDraft draft={draft} version={version} points={points} read={read} />
          </Stack>
        }
      >
        <Stack>
          <Structure
            points={points}
            read={read}
            knowledgeItemId={version?.knowledge_item_id ?? null}
            isFirst={task === null}
          />
          {canWrite ? (
            <>
              <YourWords
                draftId={draft.id}
                venue={venue}
                written={written}
                onWrite={setWritten}
                onBlockedChange={handleCheckBlocked}
                tier={textTierWord(locale, 'brief_only')}
              />
              <PostIt
                draftId={draft.id}
                task={task}
                venue={draft.venue.name}
                submitUrl={venue?.url ?? null}
                blockedReason={checkBlocked}
                onRecheckPacing={() => {
                  read.retry();
                }}
                onPosted={(placement) => {
                  setWritten(nothingWritten);
                  setEnded({ placement });
                }}
                onSkipped={() => {
                  setWritten(nothingWritten);
                  setEnded({ placement: null });
                }}
              />
            </>
          ) : null}
          {task === null ? null : <WhatHappensAfter task={task} />}
        </Stack>
      </MainAside>
    </Stack>
  );
}

function BriefPage() {
  const { t, format } = useWords();
  const [params] = useParams();
  const go = useGo();
  const read = useRead('draft.get', { draft_id: params.draft }, { events: ['draft.*'] });
  const draft = read.state === 'ready' ? read.data : null;
  const taskRead = useRead(
    'task.get',
    draft === null || draft.task_id === null ? null : { task_id: draft.task_id },
    { events: ['task.*', 'placement.*', 'product.*'] },
  );
  const task = taskRead.state === 'ready' ? taskRead.data : null;
  const products = useProducts();
  const discuss = useDiscuss();
  const route = task?.place?.post_route ?? draft?.route ?? null;
  // Where "Posts as you" is on the task has a draft, and this address opens it.
  const isText = draft?.kind === 'text';
  const { address, to } = go;
  const asDraft = to('Draft', { draft: params.draft, walk: params.walk });
  useEffect(() => {
    if (isText) address(asDraft, { replace: true });
  }, [isText, asDraft, address]);
  const product =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === draft?.product_id) : undefined;
  const isReady = draft !== null && (draft.task_id === null || task !== null);
  const day = task === null ? '' : format.day(noonOf(task.due_date));
  const due =
    task === null || !isOpen(task)
      ? undefined
      : task.due_time === null
        ? t('brief.due', { day })
        : t('brief.due_at', { day, time: task.due_time });
  return (
    <Stack gap={24}>
      <PageHead
        eyebrow={
          draft === null
            ? undefined
            : [product?.name, draft.venue.name, due].filter((part) => part !== undefined).join(' · ')
        }
        lead={product === undefined ? undefined : <ProductDot color={productColor(product.place)} />}
        title={isReady ? t(titleOf(draft, task), { venue: draft.venue.name }) : t('screen.Brief')}
        sub={
          <Stack gap={8}>
            <Text tone="dim">{t('brief.sub')}</Text>
            {draft === null || isText ? null : (
              <Row wrap gap={8}>
                {route === null || route === 'none' ? null : <RouteMark route={route} />}
                <TierMark tier={task?.text_tier ?? 'brief_only'} />
                <Tag>{t('brief.optional.tag')}</Tag>
              </Row>
            )}
          </Stack>
        }
        actions={
          draft === null || isText ? undefined : (
            <ActButton
              act={discuss}
              input={{ anchor: { kind: 'draft', id: draft.id } }}
              label={t('brief.discuss')}
              icon="chat"
              anchor="discuss"
              elsewhere
            />
          )
        }
      />
      <ActAnswer act={discuss} label={t('brief.discuss')} />
      <Reading read={read}>
        {(data) =>
          isText ? null : data.task_id === null ? (
            <OneBrief draft={data} task={null} />
          ) : (
            <Reading read={taskRead}>{(of) => <OneBrief draft={data} task={of} />}</Reading>
          )
        }
      </Reading>
      <WalkEnd walk={params.walk} id={params.draft} />
    </Stack>
  );
}

export default defineScreen('Brief', { Component: BriefPage, title: (t) => t('screen.Brief') });
