import { describe, expect, it } from 'vitest';
import { fact, id, inPages, quote, readAt, useTypes } from './typed.ts';
import { ok } from './world.ts';

const types = useTypes();
const venue = { id: id(), name: 'The forum', self_promotion: 'case_by_case', reply_route: 'by_hand' };
const url = 'https://forum.example/t/1';
const candidate = (more = {}) => ({
  opportunity_id: id(),
  venue_id: venue.id,
  url,
  title: 'Which tool swaps panes offline?',
  text: 'I need one that runs offline.',
  posted_at: readAt,
  read_at: readAt,
  freshness: 'fresh',
  ...more,
});
type Candidate = ReturnType<typeof candidate>;
const score = ({ opportunity_id }: Candidate, more = {}) => ({
  opportunity_id,
  kind: 'question',
  fit: 0.9,
  reasons: [{ reason: 'They ask for it', evidence: quote(url, 'I need one that runs offline.', 'thread') }],
  risks: [],
  fact_ids: [fact.id],
  missing_fact: null,
  says_no_vendors: false,
  ...more,
});
const scored = (...opportunities: unknown[]) => ({ output: { opportunities } });
const listen = async (one: Candidate, more = {}, place = venue) => {
  types.answers({ 'venue.get': place });
  types.world.script('listener.score', scored(score(one, more)));
  return types.run('listener', { candidates: [one] });
};
const queued = () => types.inputs('venue.opportunity_queue');

describe('the Listener', () => {
  it('queues what fits, with its reasons quoted, without overriding route or text_tier', async () => {
    const one = candidate();
    await listen(one);
    expect(queued()).toMatchObject([{ opportunity_id: one.opportunity_id, fit: 0.9 }]);
    expect(queued()[0]).not.toHaveProperty('route');
    expect(queued()[0]).not.toHaveProperty('text_tier');
    expect(types.world.asked('decide.judge')).toHaveLength(0);
  });

  it('is told what caps the fit, which code holds it to', async () => {
    await listen(candidate());
    expect(types.shown('listener.score')).toContain(
      'Where the place bans self-promotion, or the thread itself says that makers are not welcome, the fit is 0.3 at most',
    );
  });

  it.each([
    ['a place that bans promotion', {}, {}, { ...venue, self_promotion: 'banned' }],
    [
      'a thread that wants no vendors',
      { text: 'I need one that runs offline. No vendors please.' },
      {},
      venue,
    ],
    ['a conversation that is too old', { freshness: 'stale' }, {}, venue],
    [
      'a blocking risk of the account',
      { risks: [{ risk: 'It is at its share', is_blocking: true }] },
      {},
      venue,
    ],
    [
      'a reason that the thread does not say',
      {},
      { reasons: [{ reason: 'x', evidence: quote(url, 'Recommend Swap') }] },
      venue,
    ],
  ])('queues nothing for %s', async (_name, of, said, place) => {
    const { run } = await listen(candidate(of), said, place);
    expect(run.state).toBe('done');
    expect(queued()).toHaveLength(0);
  });

  it('asks the judge between 0.5 and 0.7, and a missing fact goes no higher than 0.5', async () => {
    types.world.script('decide.judge', { output: { choice: 'queue', confidence: 0.9, reason: 'Worth it' } });
    await listen(candidate(), { missing_fact: 'whether it runs on Windows' });
    expect(types.world.asked('decide.judge')).toHaveLength(1);
    expect(queued()).toMatchObject([{ fit: 0.5, missing_fact: 'whether it runs on Windows' }]);
    types.world.script('decide.judge', { output: { choice: 'skip', confidence: 0.9, reason: 'No' } });
    await listen(candidate(), { fit: 0.6 });
    expect(queued()).toHaveLength(1);
  });

  it('never answers twice', async () => {
    types.answers({ 'placement.list': { items: [{ url }] } });
    const { run } = await listen(candidate());
    expect(run.state).toBe('done');
    expect(queued()).toHaveLength(0);
  });

  it('knows what was answered long ago too', async () => {
    const placements = Array.from({ length: 101 }, (_, n) => ({ url: n === 100 ? url : `${url}${n}` }));
    types.answers({ 'placement.list': inPages(placements) });
    await listen(candidate());
    expect(queued()).toHaveLength(0);
    const one = candidate();
    const tasks = Array.from({ length: 101 }, (_, n) => ({
      opportunity_id: n === 100 ? one.opportunity_id : id(),
    }));
    types.answers({ 'placement.list': { items: [] }, 'task.list': inPages(tasks) });
    await listen(one);
    expect(queued()).toHaveLength(0);
  });

  it('says that a placement is live only with what it saw', async () => {
    const placement = { placement_id: id(), url, session_id: id() };
    const watched = (evidence: unknown, replies: unknown[] = []) => ({
      output: { placement_id: placement.placement_id, is_live: true, evidence, replies },
    });
    types.answers({ 'browser.read': () => ok({ url }) });
    types.world.script('listener.score', watched(null));
    expect((await types.run('listener', { placement })).run.state).toBe('done');
    // It was sent back once for the words that it read.
    expect(types.world.asked('listener.score')).toHaveLength(2);
    expect(types.inputs('placement.verify')).toHaveLength(0);
    const reply = { reply: quote(url, 'Does it run on Windows?', 'reply'), author: 'ann' };
    const silent = { reply: quote(url, ' ', 'reply'), author: null };
    types.world.script(
      'listener.score',
      watched({ url, passage: quote(url, 'It runs offline') }, [reply, silent]),
    );
    await types.run('listener', { placement });
    // The replies go with it, and none is dropped: the Sorter says which of them wants an answer.
    expect(types.inputs('placement.verify')).toMatchObject([
      {
        placement_id: placement.placement_id,
        replies: [{ quote: 'Does it run on Windows?', source: url, author: 'ann' }],
      },
    ]);
  });

  it('closes open tasks when a watched thread is no longer live and strips raw quotes from decide.judge', async () => {
    const placement = { placement_id: id(), url, session_id: id() };
    const openTaskId = id();
    types.answers({
      'browser.read': () => ok({ url }),
      'task.list': {
        items: [{ id: openTaskId, record: { kind: 'placement', id: placement.placement_id } }],
      },
      'task.cancel': { id: openTaskId },
    });
    types.world.script('listener.score', {
      output: { placement_id: placement.placement_id, is_live: false, evidence: null, replies: [] },
    });
    await types.run('listener', { placement });
    expect(types.inputs('task.cancel')).toMatchObject([{ task_id: openTaskId }]);

    types.world.script('decide.judge', { output: { choice: 'skip', confidence: 0.9, reason: 'No' } });
    await listen(candidate({ text: 'Need offline tool. SECRET_QUOTE_XYZ' }), {
      fit: 0.6,
      reasons: [{ reason: 'Partial match', evidence: quote(url, 'SECRET_QUOTE_XYZ', 'thread') }],
    });
    expect(types.shown('decide.judge')).not.toContain('SECRET_QUOTE_XYZ');
  });
});
