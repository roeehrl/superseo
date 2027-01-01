/** Only the three reviewed public metadata fields. Preserve topics already on GitHub. */
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import { bearer, get, ownRepository, problem, repos, repositoryName, send, signIn } from './client.ts';

const topic = z.string().regex(/^[a-z0-9][a-z0-9-]{0,49}$/);
const input = z.strictObject({
  repository: repositoryName,
  description: z.string().trim().min(1).max(350),
  homepage: z.url({ protocol: /^https$/ }).max(2048),
  topics: z.array(topic).max(20),
});
const actual = z.object({
  full_name: z.string(),
  description: z.string().nullable(),
  homepage: z.string().nullish(),
  topics: z.array(z.string()),
  archived: z.boolean(),
  private: z.boolean(),
});
type Changes = z.infer<typeof input>;
async function current(ctx: ConnectorContext, args: Changes) {
  ownRepository(ctx, args.repository, 'administration');
  const repo = await get(ctx, repos(args.repository), actual, {
    is_unkept: true,
    as: bearer(await signIn(ctx, 'once')),
  });
  if (repo.archived || repo.private || repo.full_name.toLowerCase() !== args.repository.toLowerCase())
    throw problem('invalid', 'Expected the same public, active repository.');
  const url = new URL(args.homepage);
  if (url.username || url.password || url.search || url.hash)
    throw problem('invalid', 'Use a public homepage without credentials, a query or a fragment.');
  const names = [...new Set([...repo.topics, ...args.topics])];
  if (names.length > 20) throw problem('invalid', 'The additional topics would exceed the repository limit.');
  return {
    names,
    addTopics: names.length !== repo.topics.length,
    edit: repo.description !== args.description || repo.homepage !== args.homepage,
  };
}

export const metadata = write({
  capability: 'metadata.write',
  args: input,
  answer: z.strictObject({ repository: z.string() }),
  repeat: 'find',
  async find(context, args) {
    const { edit, addTopics } = await current(context, args);
    return edit || addTopics ? null : { repository: args.repository };
  },
  async run(context, args) {
    const { names, edit, addTopics } = await current(context, args);
    const { repository, description, homepage } = args;
    if (edit)
      await send(context, {
        url: repos(repository),
        method: 'PATCH',
        json: { description, homepage },
        answer: z.object({ full_name: z.string() }),
        is_unkept: true,
        as: bearer(await signIn(context, 'once')),
      });
    if (addTopics)
      await send(context, {
        url: `${repos(repository)}/topics`,
        method: 'PUT',
        json: { names },
        answer: z.object({ names: z.array(z.string()) }),
      });
    const after = await current(context, args);
    if (after.edit || after.addTopics)
      throw problem(
        'invalid',
        'GitHub did not confirm every requested change. Check the repository before retrying.',
      );
    return { repository };
  },
});
