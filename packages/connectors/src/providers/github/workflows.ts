/**
 * The runs of a workflow file: how the platform learns whether the install line works on each system, and why
 * it does not. Chapter 12 section 5.4.
 */
import { z } from 'zod';
import { isConnectorError } from '../../core/errors.ts';
import { addressCursor, get, onRepository, orNull, readList, repos, repositoryName, send } from './client.ts';

const ofRepository = z.strictObject({ repository: repositoryName });
const id = z.int().positive();

const runSchema = z.object({
  id: z.int(),
  run_number: z.int(),
  status: z.string().nullable(),
  conclusion: z.string().nullable(),
  event: z.string(),
  head_branch: z.string().nullable(),
  head_sha: z.string(),
  html_url: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

/** The newest first. Null when the repository has no such workflow. */
const runs = onRepository(
  'workflows.read',
  ofRepository.extend({
    /** The name of its file, such as `install-test.yml`. */
    workflow: z.string().regex(/^[\w.-]+\.ya?ml$/),
    branch: z.string().min(1).optional(),
    cursor: addressCursor,
  }),
  async (context, { repository, workflow, branch, cursor }) => {
    const found = await orNull(
      readList(context, {
        url: `${repos(repository)}/actions/workflows/${workflow}/runs`,
        query: { branch },
        answer: z.object({ workflow_runs: z.array(runSchema) }),
        items: ({ workflow_runs }) => workflow_runs,
        from: cursor,
        most_pages: 1,
      }),
    );
    if (found === null) return null;
    return {
      runs: found.items.map((run) => ({
        id: run.id,
        number: run.run_number,
        status: run.status,
        conclusion: run.conclusion,
        event: run.event,
        branch: run.head_branch,
        head_sha: run.head_sha,
        url: run.html_url,
        created_at: run.created_at,
        updated_at: run.updated_at,
      })),
      next_cursor: found.next,
    };
  },
);

const jobSchema = z.object({
  id: z.int(),
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  html_url: z.string().nullable(),
  /** What it runs on, such as `ubuntu-latest`. */
  labels: z.array(z.string()),
  started_at: z.string().nullish(),
  completed_at: z.string().nullable(),
  steps: z.array(z.object({ name: z.string(), conclusion: z.string().nullable() })).optional(),
});
const jobOf = (job: z.infer<typeof jobSchema>) => ({
  id: job.id,
  name: job.name,
  status: job.status,
  conclusion: job.conclusion,
  runs_on: job.labels,
  failed_steps: (job.steps ?? [])
    .filter(({ conclusion }) => conclusion === 'failure')
    .map(({ name }) => name),
  url: job.html_url,
  started_at: job.started_at ?? null,
  completed_at: job.completed_at,
});

/** The jobs of the last try of a run: one for each system. */
const jobs = onRepository(
  'workflows.read',
  ofRepository.extend({ run_id: id }),
  async (context, { repository, run_id }) => {
    const { items } = await readList(context, {
      url: `${repos(repository)}/actions/runs/${run_id}/jobs`,
      query: { filter: 'latest' },
      answer: z.object({ jobs: z.array(jobSchema) }),
      items: (found) => found.jobs,
    });
    return { jobs: items.map(jobOf) };
  },
);

/** The end of a log says what failed. More than this helps nobody who reads it. */
const longestLog = 200_000;

/** The log is text from outside: whoever changes the repository writes it. Null when GitHub dropped it. */
const log = onRepository(
  'workflows.read',
  ofRepository.extend({ job_id: id }),
  async (context, { repository, job_id }) => {
    const url = `${repos(repository)}/actions/jobs/${job_id}`;
    let text: string | null = null;
    try {
      text = (await send(context, { url: `${url}/logs`, answer: 'text' })).body as string;
    } catch (error) {
      if (!isConnectorError(error, 'not_found')) throw error;
    }
    const job = await get(context, url, jobSchema);
    return {
      ...jobOf(job),
      log: text === null ? null : text.slice(-longestLog),
      is_cut: text !== null && text.length > longestLog,
    };
  },
);

export const workflowReads = {
  workflow_runs: runs,
  workflow_jobs: jobs,
  workflow_log: log,
};
