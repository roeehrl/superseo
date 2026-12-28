/** Queue impact card for Revision. Chapter 18a §12.4. */
import type { DataOf } from '@superseo/screens/define';
import { useWords } from '@superseo/screens/define';
import { RouteMark, TierMark } from '@superseo/screens/records';
import { Card, Chip, HBar, List, ListRow, Row, Stack, Text } from '@superseo/ui';

type RevisionFull = DataOf<'main', 'revision.get'>;
type QueueTask = RevisionFull['queue']['added'][number];

function QueueGroup({
  title,
  items,
  chipState,
  chipLabel,
}: {
  title: string;
  items: readonly QueueTask[];
  chipState: 'fair' | 'foul' | 'watch' | 'sea';
  chipLabel: string;
}) {
  const { t, format } = useWords();
  if (items.length === 0) return null;
  return (
    <Stack gap={4}>
      <Text size="label" face="mono" tone="faint">
        {title}
      </Text>
      <List label={title}>
        {items.map((task, idx) => (
          <ListRow
            key={task.task_id ?? `${title}-${idx}`}
            title={task.title}
            meta={[
              task.venue?.name ?? null,
              task.due_date === null ? null : format.day(task.due_date),
              task.due_date_now === null
                ? null
                : t('revision.queue.moved_from', { from: format.day(task.due_date_now) }),
              t('revision.queue.minutes', { minutes: format.number(task.minutes) }),
            ]
              .filter((one): one is string => one !== null)
              .join(' · ')}
            trail={
              <Row wrap gap={6}>
                {task.route === null ? null : <RouteMark route={task.route} />}
                {task.text_tier === null ? null : <TierMark tier={task.text_tier} />}
                <Chip state={chipState}>{chipLabel}</Chip>
              </Row>
            }
          />
        ))}
      </List>
    </Stack>
  );
}

export function QueueImpactCard({ queue }: { queue: RevisionFull['queue'] }) {
  const { t } = useWords();
  const isEmpty =
    queue.added.length === 0 &&
    queue.removed.length === 0 &&
    queue.moved.length === 0 &&
    queue.made.length === 0;

  const nowMinutes = [...queue.removed, ...queue.moved].reduce((sum, task) => sum + task.minutes, 0);
  const afterMinutes = [...queue.added, ...queue.moved].reduce((sum, task) => sum + task.minutes, 0);
  const maxMinutes = Math.max(1, nowMinutes, afterMinutes);

  return (
    <Card level={2} title={t('revision.queue.title')} anchor="queue-impact">
      {isEmpty ? (
        <Text size="small" tone="dim">
          {t('revision.queue.empty')}
        </Text>
      ) : (
        <Stack gap={16}>
          {nowMinutes > 0 || afterMinutes > 0 ? (
            <Stack gap={6}>
              <Text size="label" face="mono" tone="faint">
                {t('revision.queue.compare_title')}
              </Text>
              <HBar
                label={t('revision.queue.compare_now')}
                share={nowMinutes / maxMinutes}
                value={t('revision.queue.minutes', { minutes: nowMinutes })}
              />
              <HBar
                label={t('revision.queue.compare_after')}
                share={afterMinutes / maxMinutes}
                value={t('revision.queue.minutes', { minutes: afterMinutes })}
                state={afterMinutes <= nowMinutes ? 'fair' : 'watch'}
              />
            </Stack>
          ) : null}
          <QueueGroup
            title={t('revision.queue.group_added')}
            items={queue.added}
            chipState="fair"
            chipLabel={t('revision.diff.added')}
          />
          <QueueGroup
            title={t('revision.queue.group_removed')}
            items={queue.removed}
            chipState="foul"
            chipLabel={t('revision.diff.removed')}
          />
          <QueueGroup
            title={t('revision.queue.group_moved')}
            items={queue.moved}
            chipState="watch"
            chipLabel={t('revision.queue.group_moved')}
          />
          <QueueGroup
            title={t('revision.queue.group_made')}
            items={queue.made}
            chipState="sea"
            chipLabel={t('revision.queue.group_made')}
          />
        </Stack>
      )}
    </Card>
  );
}
