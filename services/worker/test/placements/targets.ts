/** What the schedule finds to queue for, by the name of its list. */
import { accounts, ownPosts, repliesDue } from '../../src/schedule/targets.ts';
import { org_id, type World } from './world.ts';

const targets = { accounts, ownPosts, repliesDue };

export const findTargets = async (
  { app }: World,
  list: 'accounts' | 'ownPosts' | 'repliesDue',
): Promise<string[]> => {
  const found = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    targets[list](trx, { orgId: org_id, now: app.clock.now() }),
  );
  return found.map(({ id }) => id);
};
