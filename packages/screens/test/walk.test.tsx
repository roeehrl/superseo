/** Working a list in order: the `walk` of an address. Chapter 18a section 4. */
import { fixedId } from '@superseo/testing/ids';
import { act, screen as page } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { usePlace } from '../src/define/place.tsx';
import type { DataOf } from '../src/define/types.ts';
import { ok } from '../src/testing/index.ts';
import { stepsOfQueue, useWalk, type Walk, WalkEnd } from '../src/walk/index.ts';
import { main, mainAnswers, pages } from './frames.tsx';

const id = (kind: 'approval' | 'draft', key: string) => fixedId(kind, key);
function Walked({ of }: { of: 'approval' | 'draft' }) {
  const { raw } = usePlace();
  return <WalkEnd walk={(raw.walk ?? null) as Walk | null} id={String(raw[of])} />;
}
afterEach(() => {
  for (const name of ['ApprovalDetail', 'Draft', 'Brief']) delete pages[name];
});

type Queue = DataOf<'main', 'queue.get'>;
type Approvals = DataOf<'main', 'approval.list'>;
/** The fields that the order depends on. */
const task = (more: object) => ({ approval: null, draft_id: null, draft_kind: null, handoff: null, ...more });
const queue = {
  groups: [
    {
      tasks: [
        task({
          approval: { id: id('approval', 'one') },
          draft_id: id('draft', 'of one'),
          draft_kind: 'text',
        }),
        task({ draft_id: id('draft', 'brief'), draft_kind: 'brief' }),
      ],
      others: [
        { what: 'question', id: 'q' },
        { what: 'approval', approval: { id: id('approval', 'two') } },
        { what: 'handoff', handoff: { id: fixedId('handoff', 'one') } },
      ],
    },
    { tasks: [task({}), task({ draft_id: id('draft', 'text'), draft_kind: 'text' })], others: [] },
  ],
} as unknown as Queue;

/** As the cache holds an answer that was read: the whole queue is long, and the order needs these fields alone. */
async function walk(
  name: 'ApprovalDetail' | 'Draft' | 'Brief',
  record: string,
  kind: Walk | null,
  answers: object = {},
) {
  pages.ApprovalDetail = () => <Walked of="approval" />;
  pages.Draft = () => <Walked of="draft" />;
  pages.Brief = () => <Walked of="draft" />;
  return main.renderScreen(name, {
    framed: true,
    params: {
      [name === 'ApprovalDetail' ? 'approval' : 'draft']: record,
      ...(kind === null ? {} : { walk: kind }),
    } as never,
    answers: { ...mainAnswers, ...answers },
  });
}
const listed = (mainAnswers as unknown as { 'approval.list': { data: Approvals } })['approval.list'].data;

describe('the order of the queue', () => {
  it('goes from group to group, with the page of each and nothing twice', () => {
    expect(stepsOfQueue(queue).map(({ screen, id: of }) => [screen, of])).toEqual([
      ['ApprovalDetail', id('approval', 'one')],
      ['Brief', id('draft', 'brief')],
      ['ApprovalDetail', id('approval', 'two')],
      ['Draft', id('draft', 'text')],
    ]);
    expect(stepsOfQueue({ groups: [...queue.groups, ...queue.groups] })).toHaveLength(4);
  });
});

describe('the end of a page', () => {
  it('has nothing where the page was not opened from a list', async () => {
    const drawn = await walk('ApprovalDetail', id('approval', 'one'), null);
    expect(page.queryByTestId('walk-next')).toBeNull();
    expect(drawn.api.callsOf('queue.get')).toEqual([]);
  });

  it('goes through the requests, one after the other, and ends', async () => {
    const drawn = await walk('ApprovalDetail', id('approval', 'one'), 'approvals');
    expect(page.getByText('1 left')).not.toBeNull();
    await drawn.user.click(page.getByTestId('walk-next'));
    await drawn.settle();
    expect(drawn.address()).toBe(`/approvals/${id('approval', 'two')}?walk=approvals`);
    expect(page.queryByTestId('walk-next')).toBeNull();
    expect(page.getByText('This was the last one.')).not.toBeNull();
    expect(page.getByTestId('walk-back').getAttribute('href')).toBe('/approvals');
  });

  it('knows what comes next after the open one was decided and has left the list', async () => {
    const [one, two] = listed.items;
    if (one === undefined || two === undefined) throw new Error('Two requests');
    const three = { ...two, id: id('approval', 'three') };
    const drawn = await walk('ApprovalDetail', two.id, 'approvals', {
      'approval.list': ok({ ...listed, items: [one, two, three] }),
    });
    drawn.api.answer({ 'approval.list': ok({ ...listed, items: [one, three] }) } as never);
    await drawn.event('approval.approved', { kind: 'approvals', id: two.id });
    expect(page.getByText('1 left')).not.toBeNull();
    expect(page.getByTestId('walk-next').getAttribute('href')).toBe(`/approvals/${three.id}?walk=approvals`);
  });

  it('says that there are more than were read', async () => {
    await walk('ApprovalDetail', id('approval', 'one'), 'approvals', {
      'approval.list': ok({ ...listed, next_cursor: 'more' }),
    });
    expect(page.getByText('More than 1 left')).not.toBeNull();
  });

  it.each([
    ['Draft', id('draft', 'of one'), '3 left', `/briefs/${id('draft', 'brief')}?walk=queue`],
    ['Brief', id('draft', 'brief'), '2 left', `/approvals/${id('approval', 'two')}?walk=queue`],
    ['ApprovalDetail', id('approval', 'two'), '1 left', `/drafts/${id('draft', 'text')}?walk=queue`],
    ['Draft', id('draft', 'text'), 'This was the last one.', null],
  ] as const)('goes through the queue over its kinds of page: %s %s', async (name, record, says, next) => {
    // The sample has the fields of the order alone, so it is put where the answer of the server would be.
    const drawn = await walk(name, record, 'queue', { 'queue.get': { stuck: true } });
    await act(async () => {
      const { queries } = drawn.engine.cache;
      for (const { queryKey } of queries.getQueryCache().getAll())
        if (queryKey[2] === 'queue.get')
          queries.setQueryData(queryKey, {
            answer: { status: 'ok', data: queue },
            read_at: drawn.clock.now().toISOString(),
            is_kept: false,
          });
    });
    await drawn.settle();
    expect(page.getByText(says)).not.toBeNull();
    expect(page.queryByTestId('walk-next')?.getAttribute('href') ?? null).toBe(next);
    if (next === null) expect(page.getByTestId('walk-back').getAttribute('href')).toBe('/today');
  });

  it('exposes previous from useWalk and remembers it after the current record leaves the list', async () => {
    const [one, two] = listed.items;
    if (one === undefined || two === undefined) throw new Error('Two requests');
    const three = { ...two, id: id('approval', 'three') };
    function PrevView() {
      const { raw } = usePlace();
      const now = useWalk('approvals', String(raw.approval));
      return (
        <>
          <span data-testid="walk-prev">{now?.previous ?? 'none'}</span>
          <span data-testid="walk-next-url">{now?.next ?? 'none'}</span>
        </>
      );
    }
    pages.ApprovalDetail = PrevView;
    const first = await main.renderScreen('ApprovalDetail', {
      framed: true,
      params: { approval: one.id, walk: 'approvals' } as never,
      answers: { ...mainAnswers, 'approval.list': ok({ ...listed, items: [one, two, three] }) },
    });
    expect(page.getByTestId('walk-prev').textContent).toBe('none');
    expect(page.getByTestId('walk-next-url').textContent).toBe(`/approvals/${two.id}?walk=approvals`);
    first.unmount();

    pages.ApprovalDetail = PrevView;
    const middle = await main.renderScreen('ApprovalDetail', {
      framed: true,
      params: { approval: two.id, walk: 'approvals' } as never,
      answers: { ...mainAnswers, 'approval.list': ok({ ...listed, items: [one, two, three] }) },
    });
    expect(page.getByTestId('walk-prev').textContent).toBe(`/approvals/${one.id}?walk=approvals`);
    expect(page.getByTestId('walk-next-url').textContent).toBe(`/approvals/${three.id}?walk=approvals`);

    middle.api.answer({ 'approval.list': ok({ ...listed, items: [one, three] }) } as never);
    await middle.event('approval.approved', { kind: 'approvals', id: two.id });
    expect(page.getByTestId('walk-prev').textContent).toBe(`/approvals/${one.id}?walk=approvals`);
    expect(page.getByTestId('walk-next-url').textContent).toBe(`/approvals/${three.id}?walk=approvals`);
  });
});
