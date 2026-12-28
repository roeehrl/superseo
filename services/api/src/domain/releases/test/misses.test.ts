/** The trip `sent_back` for drafts that never come to the release step. Chapter 21 section 8.2, chapter 28 section 2.4. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSweep } from '../../machines/sweep.ts';
import { createReleaseWorld, type DraftOptions, type ReleaseWorld } from '../../release/test/world.ts';

const minute = 60_000;
let world: ReleaseWorld;
let standing: string;
beforeEach(async () => {
  world = await createReleaseWorld();
  standing = (await world.standing()).id;
});
afterEach(() => world.app.close());

const streak = async () => (await world.standingRow(standing)).miss_streak;
/** A post that the checks stopped, for the account of the standing approval. */
const stopped = async (set: object = {}, options: DraftOptions = {}) => {
  const version = await world.draft({ checks: { rulebook: 'fail' }, ...options });
  await world.flag(version, { account_id: world.account.id, ...set });
  return version;
};

describe('a draft that goes to a person because its checks failed', () => {
  it('pauses the standing approval at the third in a row', async () => {
    await stopped();
    await stopped();
    expect(await world.standingRow(standing)).toMatchObject({ state: 'active', miss_streak: 2 });
    await stopped();
    expect(await world.standingRow(standing)).toMatchObject({ state: 'paused', trip: 'sent_back' });
    expect((await world.events('standing.paused')).at(-1)?.params).toMatchObject({ trip: 'sent_back' });
  });

  it('counts once for a draft, after the second round of the writer and not before', async () => {
    const version = await stopped({ review_rounds: 1 });
    expect(await streak()).toBe(0);
    await world.flag(version, { account_id: world.account.id });
    expect(await streak()).toBe(1);
    // A person has it, and it is checked again.
    await world.flag(version, { account_id: world.account.id });
    expect(await streak()).toBe(1);
  });

  it('is no miss outside the scope, nor when a person or their agent wrote it', async () => {
    await stopped({}, { text_kind: 'answer' });
    await stopped({}, { venue_id: (await world.placeWith()).id });
    await stopped({}, { author: 'person' });
    await stopped({}, { author: 'person_agent' });
    await stopped({ route: 'by_hand' });
    expect(await streak()).toBe(0);
  });
});

describe('a check that could not run', () => {
  const missed = async (sinceMinutes: number) => {
    const version = await world.draft({ checks: { rulebook: 'not_run' } });
    await world.flag(version, { account_id: world.account.id, review_rounds: 0 }, 'not_run');
    const since = new Date(world.clock.now().getTime() - sinceMinutes * minute);
    await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('guardrail_checks')
        .set({ not_run_since: since, retry_at: world.clock.now() })
        .where('draft_version_id', '=', version.id)
        .where('check_key', '=', 'rulebook')
        .execute(),
    );
  };
  const sweep = async () => {
    const { api } = world.app.main;
    const { database } = world.app;
    const swept = await createSweep({
      app: database.api,
      system: database.system,
      admin: database.admin,
      clock: world.clock,
      ids: api.ids,
      machines: api.ports.machines,
      jobs: api.ports.jobs,
    }).organization(world.org_id, new Date(world.clock.now().getTime() - 5 * minute));
    expect(swept.failed).toEqual([]);
  };

  it('is a miss once it was tried for an hour, and not while it is tried', async () => {
    await missed(30);
    await sweep();
    expect(await streak()).toBe(0);
    await missed(60);
    await sweep();
    expect(await streak()).toBe(1);
  });
});
