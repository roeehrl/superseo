/** Promoted routes currently inside their 28-day watch window (`model.route_history`). Chapter 18b section 5.10. */
import { ActButton, ListReading } from '@superseo/screens/answer';
import { screenHooks, useWords } from '@superseo/screens/define';
import { Card, Empty, Field, Input, Row, Stack, Tag, Text } from '@superseo/ui';
import { useState } from 'react';
import { refreshShadows, type WatchItem } from './evals.ts';

const { useReadPages, useAct } = screenHooks('AdminEvaluations');

function WatchRow({ item }: { item: WatchItem }) {
  const { t, format } = useWords();
  const [reason, setReason] = useState('');
  const rollback = useAct('model.route_rollback', { refresh: refreshShadows });

  return (
    <Stack gap={8}>
      <Row wrap gap={8} align="center">
        <Text face="mono" weight={600}>
          {item.task}
        </Text>
        <Tag>
          {item.compared_with === null ? `v${item.version}` : `v${item.compared_with} → v${item.version}`}
        </Tag>
        {item.watched_until === null ? null : (
          <Text size="small" tone="watch">
            {t('adminEvaluations.watch.until', { at: format.dateTime(item.watched_until) })}
          </Text>
        )}
      </Row>
      {item.rolls_back_to === null ? (
        <Text size="small" tone="faint">
          {t('adminEvaluations.watch.no_prev')}
        </Text>
      ) : (
        <Row wrap gap={8} align="end">
          <Field label={t('adminEvaluations.watch.reason')}>
            <Input value={reason} anchor={`watch-reason-${item.task}`} onChange={setReason} />
          </Field>
          <ActButton
            act={rollback}
            input={{ task: item.task, reason: reason.trim() }}
            kind="danger"
            size="small"
            label={t('adminEvaluations.watch.rollback', { task: item.task })}
            anchor={`watch-rollback-${item.task}`}
            reason={reason.trim().length > 0 ? undefined : t('adminEvaluations.watch.need_reason')}
            done={t('adminEvaluations.watch.rollback_done', {
              task: item.task,
              version: item.rolls_back_to,
            })}
          />
        </Row>
      )}
    </Stack>
  );
}

export function OnWatchCard() {
  const { t } = useWords();
  const list = useReadPages('model.route_history', { on_watch: true, limit: 20 }, { events: [] });

  return (
    <Card level={2} title={t('adminEvaluations.watch.title')} anchor="on-watch-card">
      <ListReading read={list} empty={<Empty icon="clock">{t('adminEvaluations.watch.empty')}</Empty>}>
        {(items) => (
          <Stack gap={16}>
            {items.map((item) => (
              <WatchRow key={item.id} item={item} />
            ))}
          </Stack>
        )}
      </ListReading>
    </Card>
  );
}
