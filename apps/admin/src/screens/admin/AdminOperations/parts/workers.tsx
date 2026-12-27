/** The worker processes: the last sign of each, what it serves, what it runs now and what failed. */
import { useWords } from '@superseo/screens/define';
import { MissingNumber } from '@superseo/screens/records';
import { Card, Chip, Col, List, ListRow, Mono, Note, Row, Stack, type State, Text } from '@superseo/ui';
import { dot, type Worker, type Workers } from './operations.ts';

const minute = 60_000;

const healthWords = {
  well: 'adminOperations.workers.well',
  late: 'adminOperations.workers.late',
  silent: 'adminOperations.workers.silent',
} as const satisfies Record<Worker['health'], string>;
const colours = { well: 'fair', late: 'watch', silent: 'foul' } as const satisfies Record<
  Worker['health'],
  State
>;

function OneWorker({ worker, last }: { worker: Worker; last: boolean }) {
  const { t, format } = useWords();
  const { id, release, health, started_at, heartbeat_at, concurrency, queues, running } = worker;
  return (
    <ListRow
      title={id}
      last={last}
      anchor={`worker-${id}`}
      trail={<Chip state={colours[health]}>{t(healthWords[health])}</Chip>}
      meta={
        <Text size="small" tone="dim">
          {[
            t('adminOperations.workers.busy', { running: running.length, slots: concurrency }),
            t('adminOperations.workers.heartbeat', { at: format.dateTime(heartbeat_at) }),
          ].join(dot)}
        </Text>
      }
    >
      <Stack gap={8}>
        <Text size="small" tone="dim">
          {[
            t('adminOperations.workers.release', { release }),
            t('adminOperations.workers.started', { at: format.dateTime(started_at) }),
            t('adminOperations.workers.done', { count: worker.jobs_done }),
            t('adminOperations.workers.tries_failed', { count: worker.tries_failed }),
            t('adminOperations.workers.gave_up', { count: worker.jobs_failed }),
          ].join(dot)}
        </Text>
        <Text size="small" tone="dim">
          {t('adminOperations.workers.serves', { queues: format.list(queues) })}
        </Text>
        {running.length === 0 ? (
          <Text size="small" tone="faint">
            {t('adminOperations.workers.idle')}
          </Text>
        ) : (
          <Col gap={4}>
            {running.map((job) => (
              <Row key={job.job_id} wrap gap={8}>
                <Mono size="small">{job.kind}</Mono>
                <Text size="small" tone="dim">
                  {t('adminOperations.workers.runs', {
                    for: job.org_name ?? t('adminOperations.job.platform'),
                    at: format.time(job.since),
                  })}
                </Text>
              </Row>
            ))}
          </Col>
        )}
      </Stack>
    </ListRow>
  );
}

export function WorkersCard({ data }: { data: Workers }) {
  const { t, format } = useWords();
  const { workers, silence, last_sweep_at } = data;
  return (
    <Card
      title={t('adminOperations.workers.title')}
      level={2}
      body="flush"
      anchor="workers"
      footer={
        <Text size="small" tone="dim">
          {[
            last_sweep_at === null
              ? t('adminOperations.workers.no_sweep')
              : t('adminOperations.workers.sweep', { at: format.dateTime(last_sweep_at) }),
            t('adminOperations.workers.silence', {
              late: format.duration(silence.late_after_minutes * minute, 'short'),
              silent: format.duration(silence.silent_after_minutes * minute, 'short'),
            }),
          ].join(' ')}
        </Text>
      }
    >
      {workers.length === 0 ? (
        <Card ground="none">
          <Note state="foul" title={t('adminOperations.workers.none')} anchor="no-worker">
            <MissingNumber gone={{ gap: 'not_in_yet', why: t('adminOperations.workers.none_about') }} />
          </Note>
        </Card>
      ) : (
        <List label={t('adminOperations.workers.title')}>
          {workers.map((worker, place) => (
            <OneWorker key={worker.id} worker={worker} last={place === workers.length - 1} />
          ))}
        </List>
      )}
    </Card>
  );
}
