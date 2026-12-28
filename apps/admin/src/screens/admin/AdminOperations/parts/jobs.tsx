/** The jobs that failed or are tried again. Never what a job was given: that can name a mailbox or a repository. */
import { ActAnswer, ActButton, ListReading } from '@superseo/screens/answer';
import { type Act, type ReadPages, useReaches } from '@superseo/screens/data';
import { screenHooks, useEngine, useWords } from '@superseo/screens/define';
import {
  Button,
  Card,
  Chip,
  Col,
  Empty,
  Field,
  Link,
  Mono,
  Row,
  Segments,
  Select,
  Stack,
  Table,
  Text,
} from '@superseo/ui';
import {
  aboutOrg,
  dot,
  type Job,
  type JobList,
  jobColours,
  jobReadings,
  jobStateWords,
} from './operations.ts';
import type { Organization } from './organizations.tsx';

const { useParams, useGo, useAct } = screenHooks('AdminOperations');

const any = 'any';

/** A job of the platform works for every organization, and a scoped admin has only some. */
export function useWhyNotRetry(): (job: Pick<Job, 'org_id'>) => string | undefined {
  const { t } = useWords();
  const isScoped = useReaches('scoped');
  const isAdmin = useReaches('admin');
  return ({ org_id }) =>
    org_id === null && isScoped && !isAdmin ? t('adminOperations.job.platform_only') : undefined;
}

export function RetryButton({
  act,
  job,
  elsewhere,
}: {
  act: Act<unknown, RetryInput>;
  job: Job;
  elsewhere?: boolean;
}) {
  const { t } = useWords();
  const why = useWhyNotRetry()(job);
  return (
    <ActButton
      act={act}
      input={{ ...aboutOrg(job.org_id), job_id: job.id }}
      label={t('adminOperations.job.retry')}
      name={t('adminOperations.job.retry_one', { kind: job.kind, id: job.id })}
      size="small"
      icon="refresh"
      anchor={elsewhere ? `retry-${job.id}` : 'retry'}
      disabled={why !== undefined}
      reason={why}
      elsewhere={elsewhere}
      done={t('adminOperations.job.retried')}
    />
  );
}
export type RetryInput = { org_id?: string | undefined; job_id: string };

function Filters({
  list,
  organizations,
}: {
  list: ReadPages<JobList>;
  organizations: readonly Organization[];
}) {
  const { t, format } = useWords();
  const { words } = useEngine();
  const [params, setParams] = useParams();
  const queues = list.beside?.queues ?? [];
  // The queues are counted for everyone, so with an organization chosen their counts would be of something else.
  const counted = params.org === null ? queues.filter(({ queue }) => (params.queue ?? queue) === queue) : [];
  const count = (key: 'failed' | 'retrying') => counted.reduce((sum, queue) => sum + queue[key], 0);
  const counts = {
    all: count('failed') + count('retrying'),
    failed: count('failed'),
    retrying: count('retrying'),
  };
  const segment = (value: keyof typeof counts, label: string) => ({
    value,
    label,
    anchor: `state-${value}`,
    ...(counted.length === 0 ? {} : { count: format.number(counts[value]) }),
  });
  const { org } = params;
  const isKnown = organizations.some(({ id }) => id === org);
  return (
    <Row wrap gap={12} align="end">
      <Segments
        label={t('adminOperations.jobs.state')}
        value={params.state}
        onChange={(state) => setParams({ state })}
        options={[
          segment('all', t('adminOperations.jobs.all')),
          segment('failed', t('adminOperations.state.failed')),
          segment('retrying', t('adminOperations.state.retrying')),
        ]}
      />
      <Field label={t('adminOperations.jobs.queue')}>
        <Select
          options={[
            { value: any, label: t('adminOperations.jobs.any_queue') },
            ...queues.map(({ queue }) => ({ value: queue, label: queue })),
          ]}
          value={params.queue ?? any}
          onChange={(queue) => setParams({ queue: queue === any ? null : queue })}
          closeLabel={words('answer.close')}
          anchor="filter-queue"
        />
      </Field>
      <Field label={t('adminOperations.jobs.organization')}>
        <Select
          options={[
            { value: any, label: t('adminOperations.jobs.any_organization') },
            ...organizations.map(({ id, name }) => ({ value: id, label: name })),
            ...(org === null || isKnown ? [] : [{ value: org, label: t('adminOperations.jobs.chosen') }]),
          ]}
          value={org ?? any}
          onChange={(next) => setParams({ org: next === any ? null : next })}
          closeLabel={words('answer.close')}
          anchor="filter-organization"
        />
      </Field>
    </Row>
  );
}

function About({ job }: { job: Job }) {
  const { t, format } = useWords();
  return (
    <Col gap={2}>
      <Mono size="control" weight={600}>
        {job.kind}
      </Mono>
      <Text size="small" tone="dim">
        {[t('adminOperations.job.number', { id: job.id }), format.dateTime(job.queued_at)].join(dot)}
      </Text>
    </Col>
  );
}

export function JobState({ job }: { job: Job }) {
  const { t, format } = useWords();
  return (
    <Col gap={4}>
      <Chip state={jobColours[job.state]}>{t(jobStateWords[job.state])}</Chip>
      {job.state === 'retrying' ? (
        <Text size="small" tone="dim">
          {t('adminOperations.job.next', { at: format.dateTime(job.due_at) })}
        </Text>
      ) : null}
      {job.looked_at === null ? null : (
        <Text size="small" tone="dim">
          {t('adminOperations.job.looked_at')}
        </Text>
      )}
    </Col>
  );
}

export function Jobs({
  list,
  organizations,
  onOpen,
}: {
  list: ReadPages<JobList>;
  organizations: readonly Organization[];
  onOpen: (job: Job) => void;
}) {
  const { t } = useWords();
  const go = useGo();
  const [params] = useParams();
  const retry = useAct('job.retry', { refresh: jobReadings });
  const isFiltered = params.queue !== null || params.org !== null || params.state !== 'all';
  return (
    <Card
      title={t('adminOperations.jobs.title')}
      level={2}
      body="flush"
      note={t('adminOperations.jobs.about')}
      anchor="jobs"
      footer={
        <Link href={go.to('AdminRecords', { part: 'audit', group: 'job' })} size="small">
          {t('adminOperations.jobs.audit')}
        </Link>
      }
    >
      <Stack gap={0}>
        <Col pad={16}>
          <Stack gap={12}>
            <Filters list={list} organizations={organizations} />
            <ActAnswer
              act={retry}
              label={t('adminOperations.job.retry')}
              done={t('adminOperations.job.retried')}
            />
          </Stack>
        </Col>
        <ListReading
          read={list}
          empty={
            <Empty icon="check" anchor="no-jobs">
              {t(isFiltered ? 'adminOperations.jobs.none_here' : 'adminOperations.jobs.none')}
            </Empty>
          }
        >
          {(jobs) => (
            <Table
              label={t('adminOperations.jobs.title')}
              rows={jobs}
              keyOf={({ id }) => id}
              anchorOf={({ id }) => `job-${id}`}
              minWidth={900}
              columns={[
                {
                  key: 'job',
                  head: t('adminOperations.jobs.job'),
                  share: 2.4,
                  text: ({ kind, id }) => `${kind} ${id}`,
                  cell: (job) => <About job={job} />,
                },
                {
                  key: 'for',
                  head: t('adminOperations.jobs.for'),
                  share: 0.9,
                  text: ({ org_name }) => org_name ?? t('adminOperations.job.platform'),
                  cell: ({ org_id, org_name }) =>
                    org_id === null ? (
                      <Text size="control" tone="dim">
                        {t('adminOperations.job.platform')}
                      </Text>
                    ) : (
                      <Link href={go.to('AdminCustomers', { org: org_id })} size="control">
                        {org_name ?? org_id}
                      </Link>
                    ),
                },
                {
                  key: 'error',
                  head: t('adminOperations.jobs.error'),
                  share: 1.8,
                  text: ({ error }) => error ?? '',
                  cell: ({ error }) => (
                    <Text size="small" tone="dim">
                      {error ?? t('adminOperations.job.no_error')}
                    </Text>
                  ),
                },
                {
                  key: 'tries',
                  head: t('adminOperations.jobs.tries'),
                  share: 0.7,
                  cell: ({ tries, most_tries }) =>
                    t('adminOperations.job.tries', { tries, most: most_tries }),
                },
                {
                  key: 'state',
                  head: t('adminOperations.jobs.state'),
                  share: 1.1,
                  text: ({ state }) => t(jobStateWords[state]),
                  cell: (job) => <JobState job={job} />,
                },
                {
                  key: 'do',
                  head: t('adminOperations.jobs.do'),
                  quiet: true,
                  share: 1.1,
                  text: () => '',
                  cell: (job) => (
                    <Col gap={4}>
                      <Button
                        label={t('adminOperations.jobs.open')}
                        name={t('adminOperations.jobs.open_one', { kind: job.kind, id: job.id })}
                        size="small"
                        anchor={`open-${job.id}`}
                        onPress={() => onOpen(job)}
                      />
                      {job.state === 'retrying' ? <RetryButton act={retry} job={job} elsewhere /> : null}
                    </Col>
                  ),
                },
              ]}
            />
          )}
        </ListReading>
      </Stack>
    </Card>
  );
}
