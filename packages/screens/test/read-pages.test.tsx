/** Tests for `useReadPagesOperation` merging `outside` blocks across loaded pages. */
import { screen as page } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useReadPagesOperation } from '../src/data/read.ts';
import type { DataOf } from '../src/define/types.ts';
import { main, mainAnswers, pages } from './frames.tsx';

afterEach(() => {
  delete pages.Approvals;
});

const outsideOf = (from: string, text: string) => ({
  from,
  source: 'reddit.com',
  read_at: '2027-01-12T08:00:00.000Z',
  text,
});

const sampleApprovals = (
  mainAnswers as unknown as {
    'approval.list': { readonly data: DataOf<'main', 'approval.list'> };
  }
)['approval.list'].data;

describe('useReadPagesOperation', () => {
  it('merges outside blocks across page 1 and page 2+', async () => {
    const [itemOne, itemTwo] = sampleApprovals.items;
    if (itemOne === undefined || itemTwo === undefined) throw new Error('Expected two sample approvals');
    const first = outsideOf('u/one', 'First page quote');
    const second = outsideOf('u/two', 'Second page quote');
    function ListView() {
      const read = useReadPagesOperation('approval.list', { states: ['pending'] }, { events: [] });
      return (
        <>
          <div data-testid="items">{read.items.map((item: { id: string }) => item.id).join(',')}</div>
          <div data-testid="outside">{read.outside.map((entry) => entry.text).join('|')}</div>
          {read.hasMore ? (
            <button type="button" onClick={read.more}>
              {'More'}
            </button>
          ) : null}
        </>
      );
    }
    pages.Approvals = ListView;
    const drawn = await main.renderScreen('Approvals', {
      answers: {
        ...mainAnswers,
        'approval.list': (input: { cursor?: string }) =>
          input.cursor === undefined
            ? {
                status: 'ok',
                data: { ...sampleApprovals, items: [itemOne], next_cursor: 'p2' },
                outside: [first],
              }
            : {
                status: 'ok',
                data: { ...sampleApprovals, items: [itemTwo], next_cursor: null },
                outside: [second],
              },
      } as never,
    });
    expect(page.getByTestId('items').textContent).toBe(itemOne.id);
    expect(page.getByTestId('outside').textContent).toBe('First page quote');
    await drawn.press('More');
    expect(page.getByTestId('items').textContent).toBe(`${itemOne.id},${itemTwo.id}`);
    expect(page.getByTestId('outside').textContent).toBe('First page quote|Second page quote');
  });
});
