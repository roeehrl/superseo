/** Post by hand on a phone: `/briefs/:draft` and `/drafts/:draft`. Chapter 18b section 6.4. */
import { Reading } from '@superseo/screens/answer';
import { useWhyNot } from '@superseo/screens/data';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { CopyButton, Outside, RouteMark, TierMark } from '@superseo/screens/records';
import { PhonePage, useProducts } from '@superseo/screens/shell';
import { WalkEnd } from '@superseo/screens/walk';
import { Badge, Button, Card, Link, Mono, Note, Prose, Row, Stack, Text } from '@superseo/ui';
import { useState } from 'react';
import { Foot, SkipModal } from './parts/actions.tsx';
import {
  type Draft,
  isOpen,
  newestOf,
  noonOf,
  pointsOf,
  postEvents,
  type Task,
  unmetGateOf,
  type Venue,
} from './parts/post.ts';
import { RulesCard, TaggedLinkCard } from './parts/rules.tsx';
import { WriteHereFirst } from './parts/write.tsx';

const { useRead, useParams, useGo } = screenHooks('PhonePostByHand');

function TaskSummary({
  task,
  outsideText,
}: {
  task: Task;
  outsideText: Parameters<typeof Outside>[0]['text'] | undefined;
}) {
  const { t } = useWords();
  const go = useGo();
  const unmet = unmetGateOf(task);
  return (
    <Stack gap={12}>
      {outsideText === undefined ? null : <Outside text={outsideText} anchor="opportunity-outside" />}

      {task.state === 'done' ? (
        <Note state="fair" icon="check" title={t('phonePostByHand.state.done')} anchor="task-done">
          <Link size="small" href={go.to('Placements')}>
            {t('phonePostByHand.state.done_placements')}
          </Link>
        </Note>
      ) : task.state === 'skipped' ? (
        <Note title={t('phonePostByHand.state.skipped')} anchor="task-skipped">
          {task.closed_reason ?? undefined}
        </Note>
      ) : task.state === 'not_posted' ? (
        <Note title={t('phonePostByHand.state.not_posted')} anchor="task-not-posted" />
      ) : task.state === 'cancelled' ? (
        <Note title={t('phonePostByHand.state.cancelled')} anchor="task-cancelled">
          {task.closed_reason ?? undefined}
        </Note>
      ) : null}

      {unmet === null ? null : (
        <Note state="watch" anchor="gate-unmet">
          {t('phonePostByHand.state.gate_unmet', { says: unmet.says })}
        </Note>
      )}
    </Stack>
  );
}

function Content({
  draft,
  task,
  taskRead,
  outsideText,
  venueRead,
  isWriting,
  onCloseWrite,
}: {
  draft: Draft;
  task: Task | null;
  taskRead: Parameters<typeof Reading<Task>>[0]['read'];
  outsideText: Parameters<typeof Outside>[0]['text'] | undefined;
  venueRead: Parameters<typeof Reading<Venue>>[0]['read'];
  isWriting: boolean;
  onCloseWrite: () => void;
}) {
  const { t, format } = useWords();
  const [savedNotice, setSavedNotice] = useState(false);
  const linkRead = useRead('link.get', draft.link_id === null ? null : { link_id: draft.link_id }, {
    events: [],
  });
  const version = newestOf(draft);
  const points = pointsOf(version);
  const isBrief = draft.kind === 'brief';
  const tier = task?.text_tier ?? (isBrief ? 'brief_only' : 'assisted_draft');
  const route =
    task?.route === 'by_hand' || draft.route === 'by_hand'
      ? 'by_hand'
      : (task?.route ?? task?.place?.post_route ?? draft.route ?? 'by_hand');

  const isNotByHand = !isBrief && route !== 'by_hand';

  return (
    <Stack gap={8}>
      <Row wrap gap={6} align="center">
        <RouteMark route={route} />
        <TierMark tier={tier} />
        {task?.opportunity?.fit == null ? null : (
          <Mono size="tiny" tone="dim">
            {t('phonePostByHand.meta.fit', { fit: format.number(task.opportunity.fit) })}
          </Mono>
        )}
        {task?.opportunity?.posted_at == null ? null : (
          <Text size="tiny" tone="faint">
            {t('phonePostByHand.meta.asked', { at: format.dateTime(task.opportunity.posted_at) })}
          </Text>
        )}
        {task === null || !isOpen(task) ? null : (
          <Text size="tiny" tone="faint">
            {t('phonePostByHand.meta.due', { day: format.day(noonOf(task.due_date)) })}
          </Text>
        )}
      </Row>

      {isNotByHand ? (
        <Note state="sea" icon="info" title={t('phonePostByHand.not_by_hand.title')} anchor="not-by-hand">
          {t('phonePostByHand.not_by_hand.about')}
        </Note>
      ) : null}

      {savedNotice ? (
        <Note state="fair" icon="check" title={t('phonePostByHand.write.saved')} anchor="draft-saved" />
      ) : null}

      {draft.task_id === null ? (
        <Note anchor="no-task">{t('phonePostByHand.state.no_task')}</Note>
      ) : (
        <Reading read={taskRead}>
          {(loadedTask) => <TaskSummary task={loadedTask} outsideText={outsideText} />}
        </Reading>
      )}

      <RulesCard venueRead={venueRead} venueId={draft.venue_id} venueName={draft.venue.name} />

      {draft.link_id === null ? null : <TaggedLinkCard linkRead={linkRead} />}

      {isBrief && points.structure.length > 0 ? (
        <Card title={t('phonePostByHand.points.title')} level={2} anchor="brief-points">
          <Stack gap={8}>
            {points.structure.map((point, index) => (
              <Row key={`${index}-${point}`} gap={8} align="start">
                <Badge>{format.number(index + 1)}</Badge>
                <Text size="small">{point}</Text>
              </Row>
            ))}
            {points.timing === null ? null : (
              <Stack gap={2}>
                <Text size="small" weight={600}>
                  {t('phonePostByHand.points.timing')}
                </Text>
                <Text size="small" tone="dim">
                  {points.timing}
                </Text>
              </Stack>
            )}
            {points.do_not.length === 0 ? null : (
              <Stack gap={2}>
                <Text size="small" weight={600}>
                  {t('phonePostByHand.points.do_not')}
                </Text>
                {points.do_not.map((item, index) => (
                  <Text key={`${index}-${item}`} size="small" tone="dim">
                    {item}
                  </Text>
                ))}
              </Stack>
            )}
            {points.why === null ? null : (
              <Text size="tiny" tone="faint">
                {points.why}
              </Text>
            )}
          </Stack>
        </Card>
      ) : null}

      {isBrief ? (
        <Note state="plain" anchor="brief-only-note">
          <Stack gap={4}>
            <Text size="small">{t('phonePostByHand.brief_only.about')}</Text>
            <Text size="small" tone="dim">
              {t('phonePostByHand.brief_only.desktop_hint')}
            </Text>
          </Stack>
        </Note>
      ) : version?.body != null ? (
        <Card
          title={t('phonePostByHand.draft.start')}
          level={2}
          anchor="draft-text"
          actions={
            <Row wrap gap={8} align="center">
              <CopyButton text={version.body} label={t('phonePostByHand.draft.copy')} anchor="copy-draft" />
            </Row>
          }
        >
          <Stack gap={8}>
            <Prose>{version.body}</Prose>
            <Text size="tiny" tone="faint">
              {t('phonePostByHand.draft.desktop_hint')}
            </Text>
          </Stack>
        </Card>
      ) : null}

      {isWriting && !isNotByHand ? (
        <WriteHereFirst
          draft={draft}
          version={version}
          onSaved={() => {
            setSavedNotice(true);
            onCloseWrite();
          }}
          onClose={onCloseWrite}
        />
      ) : null}
    </Stack>
  );
}

function PhonePostByHand() {
  const { t } = useWords();
  const [params] = useParams();
  const products = useProducts();
  const [isWriting, setWriting] = useState(false);
  const [isSkipping, setSkipping] = useState(false);
  const [skippedDone, setSkippedDone] = useState(false);

  const draftRead = useRead('draft.get', { draft_id: params.draft }, { events: [...postEvents] });
  const draft = draftRead.state === 'ready' ? draftRead.data : null;
  const taskRead = useRead(
    'task.get',
    draft === null || draft.task_id === null ? null : { task_id: draft.task_id },
    { events: [...postEvents] },
  );
  const task = taskRead.state === 'ready' ? taskRead.data : null;
  const venueRead = useRead('venue.get', draft === null ? null : { venue_id: draft.venue_id }, {
    events: ['venue.*'],
  });
  const venue = venueRead.state === 'ready' ? venueRead.data : null;
  const product =
    draft !== null && products.state === 'ready'
      ? products.data.items.find(({ id }) => id === draft.product_id)
      : undefined;

  const canSkip = task !== null && isOpen(task);
  const whyNotSkip = useWhyNot('task.skip');
  const route =
    draft === null
      ? 'by_hand'
      : task?.route === 'by_hand' || draft.route === 'by_hand'
        ? 'by_hand'
        : (task?.route ?? task?.place?.post_route ?? draft.route ?? 'by_hand');
  const isNotByHand = draft !== null && draft.kind !== 'brief' && route !== 'by_hand';
  const title =
    task !== null && task.state === 'done'
      ? t('phonePostByHand.title.done', { venue: draft?.venue.name ?? '' })
      : task !== null && task.state === 'skipped'
        ? t('phonePostByHand.title.skipped')
        : task !== null && task.state === 'not_posted'
          ? t('phonePostByHand.title.not_posted')
          : task !== null && task.state === 'cancelled'
            ? t('phonePostByHand.title.cancelled')
            : draft?.state === 'drafting' && newestOf(draft) === null
              ? t('phonePostByHand.title.drafting')
              : (task?.title ?? draft?.title ?? t('phonePostByHand.title.default'));
  const eyebrow =
    task != null && task.minutes > 0
      ? t('phonePostByHand.eyebrow.minutes', { minutes: task.minutes })
      : t('phonePostByHand.eyebrow');
  const sub = product === undefined ? eyebrow : `${eyebrow} · ${product.name}`;

  const outsideText =
    taskRead.state === 'ready' && task?.opportunity != null
      ? taskRead.outside.find(({ source }) => source === task.opportunity?.url)
      : undefined;

  return (
    <PhonePage
      title={title}
      sub={sub}
      trail={
        canSkip ? (
          <Button
            label={t('phonePostByHand.skip')}
            kind="ghost"
            size="small"
            disabled={whyNotSkip !== null}
            reason={whyNotSkip ?? undefined}
            onPress={() => setSkipping(true)}
            anchor="skip-button"
          />
        ) : undefined
      }
      foot={
        draft === null || isNotByHand ? undefined : (
          <Foot
            draft={draft}
            task={task}
            venue={venue}
            isWriting={isWriting}
            onWrite={() => setWriting(true)}
          />
        )
      }
    >
      {skippedDone ? (
        <Note state="fair" icon="check" title={t('phonePostByHand.act.skip.done')} anchor="skip-done" />
      ) : null}
      <Reading read={draftRead}>
        {(data) => (
          <Content
            draft={data}
            task={task}
            taskRead={taskRead}
            outsideText={outsideText}
            venueRead={venueRead}
            isWriting={isWriting}
            onCloseWrite={() => setWriting(false)}
          />
        )}
      </Reading>
      {isSkipping && task !== null ? (
        <SkipModal
          task={task}
          onClose={() => setSkipping(false)}
          onDone={() => {
            setSkipping(false);
            setSkippedDone(true);
          }}
        />
      ) : null}
      <WalkEnd walk={params.walk} id={params.draft} />
    </PhonePage>
  );
}

export default defineScreen('PhonePostByHand', {
  Component: PhonePostByHand,
  title: (t) => t('screen.PhonePostByHand'),
});
