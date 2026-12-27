/** Post by hand on a phone: `/briefs/:draft` and `/drafts/:draft`. Chapter 18b section 6.4. */
import { Reading } from '@superseo/screens/answer';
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
} from './parts/post.ts';
import { RulesCard, TaggedLinkCard } from './parts/rules.tsx';
import { WriteHereFirst } from './parts/write.tsx';

const { useRead, useParams, useGo } = screenHooks('PhonePostByHand');

function Content({
  draft,
  task,
  isWriting,
  onCloseWrite,
}: {
  draft: Draft;
  task: Task | null;
  isWriting: boolean;
  onCloseWrite: () => void;
}) {
  const { t, format } = useWords();
  const go = useGo();
  const [savedNotice, setSavedNotice] = useState(false);
  const venueRead = useRead('venue.get', { venue_id: draft.venue_id }, { events: ['venue.*'] });
  const linkRead = useRead('link.get', draft.link_id === null ? null : { link_id: draft.link_id }, {
    events: [],
  });
  const version = newestOf(draft);
  const points = pointsOf(version);
  const unmet = task === null ? null : unmetGateOf(task);
  const isBrief = draft.kind === 'brief';
  const tier = task?.text_tier ?? (isBrief ? 'brief_only' : 'assisted_draft');

  return (
    <Stack gap={12}>
      <Row wrap gap={6} align="center">
        <RouteMark route={task?.place?.post_route ?? draft.route ?? 'by_hand'} />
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

      {savedNotice ? (
        <Note state="fair" icon="check" title={t('phonePostByHand.write.saved')} anchor="draft-saved" />
      ) : null}

      {task === null ? (
        <Note anchor="no-task">{t('phonePostByHand.state.no_task')}</Note>
      ) : task.state === 'done' ? (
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

      {isBrief && points.structure.length > 0 ? (
        <Card title={t('phonePostByHand.points.title')} level={2} anchor="brief-points">
          <Stack gap={8}>
            {points.structure.map((point, index) => (
              <Row key={point} gap={8} align="start">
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
                {points.do_not.map((item) => (
                  <Text key={item} size="small" tone="dim">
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
            <Link size="small" href={go.to('Brief', { draft: draft.id })} anchor="open-brief">
              {t('phonePostByHand.brief_only.open')}
            </Link>
          </Stack>
        </Note>
      ) : version?.body != null ? (
        <Card
          title={t('phonePostByHand.draft.start')}
          level={2}
          anchor="draft-text"
          actions={
            <CopyButton text={version.body} label={t('phonePostByHand.draft.copy')} anchor="copy-draft" />
          }
          footer={
            <Link size="small" href={go.to('Draft', { draft: draft.id })} anchor="open-draft">
              {t('phonePostByHand.draft.open')}
            </Link>
          }
        >
          <Prose>{version.body}</Prose>
        </Card>
      ) : null}

      {isWriting ? (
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

      <RulesCard venueRead={venueRead} venueId={draft.venue_id} venueName={draft.venue.name} />

      {draft.link_id === null ? null : <TaggedLinkCard linkRead={linkRead} />}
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
            onPress={() => setSkipping(true)}
            anchor="skip-button"
          />
        ) : undefined
      }
      foot={
        draft === null ? undefined : (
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
          <Stack gap={12}>
            {outsideText === undefined ? null : <Outside text={outsideText} anchor="opportunity-outside" />}
            {data.task_id === null ? (
              <Content
                draft={data}
                task={null}
                isWriting={isWriting}
                onCloseWrite={() => setWriting(false)}
              />
            ) : (
              <Reading read={taskRead}>
                {(loadedTask) => (
                  <Content
                    draft={data}
                    task={loadedTask}
                    isWriting={isWriting}
                    onCloseWrite={() => setWriting(false)}
                  />
                )}
              </Reading>
            )}
          </Stack>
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
