/** What the run engine works with, made of the parts of this program. */
import { createCatalog, createOwnServer, type EngineDeps, loadMainContracts } from '@superseo/agents';
import { loadDefinitions } from '@superseo/agents/load';
import { announceChatText, announceProgress } from '@superseo/api/hub';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { asJob } from '../api.ts';
import type { WorkerParts } from '../context.ts';

export async function createEngineDeps(parts: WorkerParts): Promise<EngineDeps> {
  const { app: database, clock, ids, log, ports, pipeline, redis, config } = parts;
  return {
    machines: ports.machines,
    catalog: createCatalog(await loadDefinitions()),
    agentsOn: config.api.hard.agents,
    asJob: ({ orgId, jobKind }, work) =>
      asJob(
        { database, clock, ids, jobs: ports.jobs },
        { server: 'main', orgId, jobKind: jobKind as JobKind },
        work,
      ),
    database,
    model: ports.model,
    routes: { call: (request) => pipeline.call(request) },
    contracts: await loadMainContracts(),
    ownServer: createOwnServer({ fetch: parts.outside }),
    clock,
    ids,
    hooks: {
      alert: ({ kind, ...about }) => log.error({ alert: `agents_${kind}`, ...about }, 'An agent broke'),
      progress: ({ orgId, runId }) => {
        announceProgress(redis, orgId, { kind: 'run', id: runId }).catch((error: unknown) =>
          log.warn({ error, run_id: runId }, 'The progress of a run could not be announced'),
        );
      },
      // One connection carries them, so they arrive in the order in which the model wrote them.
      chatText: ({ orgId, runId }, part) => {
        announceChatText(redis, orgId, runId, part).catch((error: unknown) =>
          log.warn({ error, run_id: runId }, 'The text of a chat could not be shown'),
        );
      },
    },
  };
}
