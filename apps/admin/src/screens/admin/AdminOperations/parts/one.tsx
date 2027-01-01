/** One job, opened beside the page: what its kind does, how it went, and what can be done with it. */
import { ActButton, Reading } from '@superseo/screens/answer';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import { Card, Col, Drawer, Facts, Link, Mono, Note, Stack, Text } from '@superseo/ui';
import { JobState, RetryButton } from './jobs.tsx';
import { aboutOrg, isBlank, type Job, type JobDetail, jobReadings } from './operations.ts';
import { ReasonField } from './reason.tsx';

const { useRead, useAct, useForm, useGo } = screenHooks('AdminOperations');

function Known({ job }: { job: JobDetail }) {
  const { t, format } = useWords();
  const go = useGo();
  const { org_id, org_name, tries, most_tries, error, queued_at, due_at, started_at, retry } = job;
  return (
    <Facts
      items={[
        { key: 'does', term: t('adminOperations.one.does'), value: job.does },
        {
          key: 'for',
          term: t('adminOperations.jobs.for'),
          value:
            org_id === null ? (
              t('adminOperations.job.platform')
            ) : (
              <Link href={go.to('AdminCustomers', { org: org_id })}>{org_name ?? org_id}</Link>
            ),
        },
        { key: 'queue', term: t('adminOperations.jobs.queue'), value: <Mono>{job.queue}</Mono> },
        { key: 'state', term: t('adminOperations.jobs.state'), value: <JobState job={job} /> },
        {
          key: 'tries',
          term: t('adminOperations.jobs.tries'),
          value: t('adminOperations.job.tries', { tries, most: most_tries }),
        },
        ...(error === null
          ? []
          : [{ key: 'error', term: t('adminOperations.jobs.error'), value: error, anchor: 'job-error' }]),
        { key: 'queued', term: t('adminOperations.one.queued'), value: format.dateTime(queued_at) },
        ...(job.state === 'waiting' || job.state === 'scheduled' || job.state === 'retrying'
          ? [{ key: 'due', term: t('adminOperations.one.due'), value: format.dateTime(due_at) }]
          : []),
        ...(started_at === null
          ? []
          : [{ key: 'started', term: t('adminOperations.one.started'), value: format.dateTime(started_at) }]),
        ...(retry === null ? [] : [{ key: 'retry', term: t('adminOperations.one.retry'), value: retry }]),
      ]}
    />
  );
}

/** The mark that somebody looked at it. The job stays in the list and is not run again. */
function Ack({ job }: { job: JobDetail }) {
  const { t, format } = useWords();
  const form = useForm('job.ack', {
    initial: { ...aboutOrg(job.org_id), job_id: job.id },
    refresh: jobReadings,
  });
  const note = form.field('note');
  const isEmpty = isBlank(note.value);
  const { looked_at } = job;
  return (
    <Card title={t('adminOperations.ack.title')} level={3} anchor="ack">
      <Col gap={12}>
        {looked_at === null ? null : (
          <Note
            state="fair"
            title={
              looked_at.by === null
                ? t('adminOperations.ack.at', { at: format.dateTime(looked_at.at) })
                : t('adminOperations.ack.by', { at: format.dateTime(looked_at.at), name: looked_at.by })
            }
            anchor="looked-at"
          >
            <Text>{looked_at.note}</Text>
          </Note>
        )}
        <Text size="small" tone="dim">
          {t('adminOperations.ack.about')}
        </Text>
        <ReasonField
          label={t('adminOperations.ack.note')}
          hint={t('adminOperations.ack.hint')}
          field={note}
          anchor="ack-note"
        />
        <ActButton
          form={form}
          label={t('adminOperations.ack.act')}
          anchor="ack-act"
          disabled={isEmpty}
          reason={isEmpty ? t('adminOperations.ack.first') : undefined}
          done={t('adminOperations.ack.done')}
        />
      </Col>
    </Card>
  );
}

function Cancel({ job, onGone }: { job: JobDetail; onGone: (kind: string) => void }) {
  const { t } = useWords();
  const form = useForm('job.cancel', {
    initial: { ...aboutOrg(job.org_id), job_id: job.id },
    refresh: ['job.list', 'job.stats'],
    onDone: ({ kind }) => onGone(kind),
  });
  const reason = form.field('reason');
  return (
    <Card title={t('adminOperations.cancel.title')} level={3} anchor="cancel">
      <Col gap={12}>
        <Text size="small" tone="dim">
          {t('adminOperations.cancel.about')}
        </Text>
        <ReasonField
          label={t('adminOperations.cancel.reason')}
          hint={t('adminOperations.cancel.hint')}
          field={{
            ...reason,
            // An empty reason is none: the field of the contract is left out.
            onChange: (value) => reason.onChange(value === '' ? undefined : value),
          }}
          anchor="cancel-reason"
        />
        <ActButton form={form} label={t('adminOperations.cancel.act')} kind="danger" anchor="cancel-act" />
      </Col>
    </Card>
  );
}

function useRetry() {
  return useAct('job.retry', { refresh: jobReadings });
}

function Opened({
  job,
  onGone,
  retry,
}: {
  job: JobDetail;
  onGone: (kind: string) => void;
  retry: ReturnType<typeof useRetry>;
}) {
  const { t } = useWords();
  const failed = job.state === 'failed';
  const waits = job.state === 'waiting' || job.state === 'scheduled' || job.state === 'retrying';
  // The answer stays when the job is no longer one that can be tried again.
  const isRetried = retry.now.state === 'ok';
  return (
    <Stack>
      <Known job={job} />
      {job.cannot_retry === null ? null : (
        <Note state="watch" title={t('adminOperations.one.cannot_retry')} anchor="cannot-retry">
          <Text>{job.cannot_retry}</Text>
        </Note>
      )}
      {isRetried ? (
        <Note state="fair" title={t('adminOperations.job.retried')} told anchor="retried" />
      ) : (failed && job.cannot_retry === null) || job.state === 'retrying' ? (
        <RetryButton act={retry} job={job} />
      ) : null}
      {failed ? <Ack key={job.id} job={job} /> : null}
      {waits ? <Cancel key={`cancel ${job.id}`} job={job} onGone={onGone} /> : null}
    </Stack>
  );
}

export function OneJob({
  job,
  onClose,
  onGone,
}: {
  job: Pick<Job, 'id' | 'org_id' | 'kind'>;
  onClose: () => void;
  /** It was cancelled, and is in no list any more. */
  onGone: (kind: string) => void;
}) {
  const { t } = useWords();
  const { words } = useEngine();
  // The worker can finish before job.get refreshes. Keep the retry outcome on the keyed drawer.
  const retry = useRetry();
  // The platform has no event for its jobs. An act of the page reads this again.
  const read = useRead('job.get', { ...aboutOrg(job.org_id), job_id: job.id }, { events: [] });
  const isGone = read.state === 'refused' && read.refusal.reason === 'not_found';
  return (
    <Drawer
      open
      title={t('adminOperations.one.title', { kind: job.kind, id: job.id })}
      width="wide"
      closeLabel={words('answer.close')}
      onClose={onClose}
      anchor="one-job"
    >
      {isGone ? (
        retry.now.state === 'ok' ? (
          <Note state="fair" told anchor="retried" title={t('adminOperations.job.retried_gone')} />
        ) : (
          <Text>{t('adminOperations.one.gone')}</Text>
        )
      ) : (
        <Reading read={read}>{(detail) => <Opened retry={retry} job={detail} onGone={onGone} />}</Reading>
      )}
    </Drawer>
  );
}
