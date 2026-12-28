/**
 * What GitHub says is missing among the files that welcome a contributor: the check `community_files`. Chapter 12
 * sections 4.2 and 5.1. Weekly.
 */
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import { defineJob } from '../define.ts';
import { keepCheck } from '../github_jobs/findings.ts';
import { type RepositoryPayload, readRepository, repositoryPayload } from '../github_jobs/reading.ts';

const file = z.object({ is_there: z.boolean() });
const profileShape = z
  .object({
    files: z.object({
      contributing: file,
      issue_template: file,
      code_of_conduct: file,
      security_policy: file,
    }),
  })
  .nullable();

/** The four that the check asks for, in the order of the chapter. */
const asked = [
  ['contributing', 'a contributing guide'],
  ['issue_template', 'issue templates'],
  ['code_of_conduct', 'a code of conduct'],
  ['security_policy', 'a security policy'],
] as const;

export default defineJob<RepositoryPayload>({
  kind: 'collect.community_profile',
  payload: repositoryPayload,
  run: (ctx, payload) =>
    readRepository(ctx, payload, async (at) => {
      const { repository } = at;
      const profile = await at.ask('repository_community_profile', { repository }, profileShape);
      if (profile === null) throw new UnreadableError(`GitHub shows no profile of ${repository}`);
      const missing = asked.filter(([key]) => !profile.files[key].is_there).map(([, name]) => name);
      const isWhole = missing.length === 0;
      await ctx.inOrg(at.org_id, (call) =>
        keepCheck(call, at, {
          check: 'community_files',
          result: isWhole ? 'pass' : 'fail',
          severity: 'minor',
          what: isWhole
            ? 'The repository has a contributing guide, issue templates, a code of conduct and a security policy.'
            : `The repository is without ${missing.join(', ')}.`,
          address: `https://github.com/${repository}`,
          passage: null,
          fix: isWhole ? null : 'pull_request',
        }),
      );
      return undefined;
    }),
});
