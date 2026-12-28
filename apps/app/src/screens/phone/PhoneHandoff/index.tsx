/** Hand-off on a phone: `/sessions/:session`. Chapter 18b section 6.3. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { PhonePage, useProducts } from '@superseo/screens/shell';
import { Card, Chip, Link, Note, Stack, Text, Timeline, type TimelineItem } from '@superseo/ui';
import { Foot } from './parts/actions.tsx';
import {
  actionLabels,
  actorKindLabels,
  type Handoff,
  handoffEvents,
  heldMinutes,
  isRunnerOffline,
  isSessionOver,
  reasonTitles,
  runnerOfflineSince,
  type Session,
} from './parts/handoff.ts';
import { LiveView } from './parts/live.tsx';

const { useRead, useParams, useGo } = screenHooks('PhoneHandoff');

function placeOf(session: Session, fallback: string): string {
  const origin = session.handoff?.origin ?? null;
  if (origin !== null) {
    try {
      return new URL(origin).host;
    } catch {
      return origin;
    }
  }
  return session.account?.label ?? fallback;
}

function titleOf(session: Session, t: ReturnType<typeof useWords>['t']): string {
  if (isSessionOver(session)) return t('phoneHandoff.title.ended');
  if (session.handoff === null) return t('phoneHandoff.title.no_handoff');
  return t(reasonTitles[session.handoff.reason], {
    place: placeOf(session, t('phoneHandoff.place.default')),
  });
}

function StatusNote({ session, handoff }: { session: Session; handoff: Handoff | null }) {
  const { t, format } = useWords();
  const go = useGo();
  const offline = isRunnerOffline(session);
  const offlineSince = runnerOfflineSince(session);
  const cloudFallback = !offline && session.place === 'cloud' && session.runner_offline_since !== null;
  const endStateKey =
    session.state === 'failed'
      ? 'phoneHandoff.state.ended.failed'
      : session.ends_as === 'finished'
        ? 'phoneHandoff.state.ended.finished'
        : 'phoneHandoff.state.ended.stopped';

  return (
    <Stack gap={8}>
      {offline && offlineSince !== null ? (
        <Note state="foul" anchor="runner-offline">
          {t('phoneHandoff.state.runner_offline', { since: format.dateTime(offlineSince) })}
        </Note>
      ) : null}

      {cloudFallback && session.runner_offline_since !== null ? (
        <Note state="sea" anchor="runner-cloud-fallback">
          {t('phoneHandoff.state.runner_cloud_fallback', {
            since: format.dateTime(session.runner_offline_since),
          })}
        </Note>
      ) : null}

      {isSessionOver(session) ? (
        <Note
          state={session.state === 'failed' ? 'foul' : session.ends_as === 'finished' ? 'fair' : 'watch'}
          title={t('phoneHandoff.state.ended.title', {
            state: t(endStateKey),
          })}
          anchor="session-ended"
        >
          <Stack gap={4}>
            {session.end_reason === null ? null : (
              <Text>{t('phoneHandoff.state.ended.reason', { reason: session.end_reason })}</Text>
            )}
            <Link size="small" href={go.to('PhoneToday')}>
              {t('phoneHandoff.state.open_today')}
            </Link>
          </Stack>
        </Note>
      ) : null}

      {handoff?.state === 'returned' ? (
        <Note
          state="fair"
          icon="check"
          title={t('phoneHandoff.state.returned.title')}
          anchor="handoff-returned"
        >
          {t('phoneHandoff.state.returned.about')}
        </Note>
      ) : null}

      {handoff?.state === 'lapsed' ? (
        <Note state="watch" title={t('phoneHandoff.state.lapsed.title')} anchor="handoff-lapsed">
          <Stack gap={4}>
            <Text>
              {t(
                handoff.try_number >= handoff.tries_most
                  ? 'phoneHandoff.state.lapsed.last'
                  : 'phoneHandoff.state.lapsed.about',
                { of: handoff.tries_most },
              )}
            </Text>
            <Link size="small" href={go.to('PhoneNotifications')}>
              {t('phoneHandoff.state.open_notifications')}
            </Link>
          </Stack>
        </Note>
      ) : null}

      {handoff?.state === 'cancelled' ? (
        <Note state="plain" title={t('phoneHandoff.state.cancelled.title')} anchor="handoff-cancelled">
          {t('phoneHandoff.state.cancelled.about')}
        </Note>
      ) : null}

      {handoff === null && !isSessionOver(session) ? (
        <Note state="sea" anchor="no-handoff">
          {t('phoneHandoff.state.no_handoff')}
        </Note>
      ) : null}
    </Stack>
  );
}

function Steps({ session, handoff }: { session: Session; handoff: Handoff | null }) {
  const { t, format } = useWords();
  const recent = session.actions.slice(-2);
  const items: TimelineItem[] = recent.map((step) => {
    const label = t(actionLabels[step.what], {
      target: step.address ?? placeOf(session, t('phoneHandoff.place.default')),
    });
    const detailParts = [
      t(actorKindLabels[step.by]),
      step.outcome === 'blocked' && step.reason !== null
        ? t('phoneHandoff.timeline.blocked', { reason: step.reason })
        : step.outcome === 'failed' && step.reason !== null
          ? t('phoneHandoff.timeline.failed', { reason: step.reason })
          : null,
    ].filter((part): part is string => part !== null);
    if (step.outcome === 'blocked' || step.outcome === 'failed') {
      const stateLabel =
        step.reason === null
          ? t(
              step.outcome === 'failed'
                ? 'phoneHandoff.timeline.failed_plain'
                : 'phoneHandoff.timeline.blocked_plain',
            )
          : t(step.outcome === 'failed' ? 'phoneHandoff.timeline.failed' : 'phoneHandoff.timeline.blocked', {
              reason: step.reason,
            });
      return {
        key: `action-${step.n}`,
        when: format.time(step.at),
        title: label,
        detail: detailParts.join(' · '),
        state: step.outcome === 'failed' ? 'foul' : 'watch',
        stateLabel,
      };
    }
    return {
      key: `action-${step.n}`,
      when: format.time(step.at),
      title: label,
      detail: detailParts.join(' · '),
      state: 'plain',
    };
  });

  if (handoff !== null) {
    items.push({
      key: 'handoff-held',
      when: format.time(handoff.opened_at),
      title: handoff.detail !== '' ? handoff.detail : t('phoneHandoff.timeline.held_title'),
      detail: [
        t('phoneHandoff.timeline.held', { until: format.dateTime(handoff.lapses_at) }),
        t(
          handoff.try_number >= handoff.tries_most
            ? 'phoneHandoff.timeline.tries_over'
            : 'phoneHandoff.timeline.try',
          { n: handoff.try_number, of: handoff.tries_most },
        ),
      ].join(' · '),
      state: handoff.state === 'lapsed' ? 'watch' : handoff.state === 'returned' ? 'fair' : 'magenta',
      stateLabel: t(
        handoff.state === 'open'
          ? 'phoneHandoff.chip.open'
          : handoff.state === 'taken'
            ? 'phoneHandoff.chip.taken'
            : handoff.state === 'returned'
              ? 'phoneHandoff.chip.returned'
              : handoff.state === 'lapsed'
                ? 'phoneHandoff.chip.lapsed'
                : 'phoneHandoff.chip.cancelled',
      ),
    });
    if (handoff.assigned_to !== null) {
      items.push({
        key: 'handoff-assigned',
        when:
          handoff.assigned_at === null ? format.time(handoff.opened_at) : format.time(handoff.assigned_at),
        title: t('phoneHandoff.timeline.assigned', { name: handoff.assigned_to.name }),
        state: 'plain',
      });
    }
    if (handoff.taken_by !== null && handoff.taken_at !== null) {
      items.push({
        key: 'handoff-taken',
        when: format.time(handoff.taken_at),
        title: t('phoneHandoff.timeline.taken', {
          name: handoff.taken_by.name,
          at: format.time(handoff.taken_at),
        }),
        state: 'plain',
      });
    }
  }

  if (items.length === 0) return null;
  return (
    <Card title={t('phoneHandoff.timeline.label')} level={2} anchor="steps">
      <Timeline label={t('phoneHandoff.timeline.label')} items={items} />
    </Card>
  );
}

function PhoneHandoff() {
  const { t } = useWords();
  const { clock } = useEngine();
  const [params] = useParams();
  const products = useProducts();
  const read = useRead('browser.session_get', { session_id: params.session }, { events: [...handoffEvents] });
  const session = read.state === 'ready' ? read.data : null;
  const handoff = session?.handoff ?? null;
  const product =
    session?.product_id != null && products.state === 'ready'
      ? products.data.items.find(({ id }) => id === session.product_id)
      : undefined;
  const shortId = params.session.slice(0, 8);
  const sub =
    session === null
      ? t('phoneHandoff.meta.short', { id: shortId })
      : session.runner !== null
        ? t('phoneHandoff.meta.runner', { id: shortId, runner: session.runner.label })
        : session.place === 'cloud'
          ? t('phoneHandoff.meta.cloud', { id: shortId })
          : t('phoneHandoff.meta.short', { id: shortId });

  const isHeld = handoff !== null && (handoff.state === 'open' || handoff.state === 'taken');
  const minutes = isHeld ? heldMinutes(handoff.opened_at, clock.now().getTime()) : 0;

  return (
    <PhonePage
      title={session === null ? t('screen.PhoneHandoff') : titleOf(session, t)}
      sub={
        product === undefined ? sub : `${t('phoneHandoff.eyebrow', { product: product.name })} · ${shortId}`
      }
      trail={
        isHeld ? (
          <Chip state="magenta" anchor="held-chip">
            {t('phoneHandoff.chip.held', { minutes })}
          </Chip>
        ) : undefined
      }
      foot={session === null ? undefined : <Foot session={session} handoff={handoff} />}
    >
      <Reading read={read}>
        {(data) => (
          <Stack gap={12}>
            <StatusNote session={data} handoff={data.handoff} />
            {isSessionOver(data) ? null : <LiveView session={data} handoff={data.handoff} />}
            {data.task !== null || data.goal.trim() !== '' ? (
              <Card level={2} body="tight" anchor="session-task">
                <Text size="small" tone="dim">
                  {data.task !== null
                    ? t('phoneHandoff.task.title', { title: data.task.title })
                    : t('phoneHandoff.task.goal', { goal: data.goal })}
                </Text>
              </Card>
            ) : null}
            <Steps session={data} handoff={data.handoff} />
          </Stack>
        )}
      </Reading>
    </PhonePage>
  );
}

export default defineScreen('PhoneHandoff', {
  Component: PhoneHandoff,
  title: (t) => t('screen.PhoneHandoff'),
});
