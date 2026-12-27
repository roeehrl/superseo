import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Horizon, HorizonBoard, Lanes, Rose } from '../../src/charts/index.ts';
import { draw, rowsOf } from './draw.tsx';

const day = 86_400_000;
const span = { now: 0, end: 20 * day };
const line = { id: 'a', label: 'Runs alone until 6 January.', until: { at: 5 * day } };

it('says how long it runs alone, by the words of the design', () => {
  draw(<Horizon title="Runs alone until" date="Wed 6 Jan" stop="First stop: email" line={line} {...span} />);
  expect(screen.getByRole('img', { name: line.label })).toBeDefined();
  expect(screen.getByTestId('runs-alone').textContent).toBe('Runs alone untilWed 6 JanFirst stop: email');
});

it('puts a line for each product under the organization', () => {
  draw(
    <HorizonBoard
      captions={[]}
      {...span}
      lines={[
        { ...line, name: 'Codonic' },
        { ...line, id: 'b', label: 'MrFix stops.', name: 'MrFix', product: 1, detail: '2 stopped' },
      ]}
    />,
  );
  expect(screen.getAllByRole('img').map((each) => each.getAttribute('aria-label'))).toEqual([
    line.label,
    'MrFix stops.',
  ]);
  expect(screen.getByText('2 stopped')).toBeDefined();
});

const rose = (open: () => void) => (
  <Rose
    label="Two ways"
    petals={[
      { id: 'search', name: 'Search', value: 940, says: '940', unit: 'clicks', before: 690, onPress: open },
      { id: 'social', name: 'Social', value: null, gap: 'Not connected yet' },
    ]}
    format={String}
    words={{ surface: 'Surface', now: 'Now', before: 'Before', gap: 'No data' }}
  />
);

it('opens a surface from its petal, and says why another is empty', () => {
  const open = vi.fn();
  const { container } = draw(rose(open));
  fireEvent.click(screen.getByRole('button', { name: 'Search, 940 clicks' }));
  expect(open).toHaveBeenCalledOnce();
  expect(screen.getByTestId('petal-social')).toBeDefined();
  expect(rowsOf(container)).toEqual([
    ['Surface', 'Now', 'Before'],
    ['Search', '940 clicks', '690'],
    ['Social', 'Not connected yet', 'No data'],
  ]);
});

it('does not mirror the compass, and keeps its buttons over its words', () => {
  const place = (direction: 'ltr' | 'rtl') => {
    const { container, unmount } = draw(
      rose(() => undefined),
      { direction },
    );
    const north = container.querySelector('path[d]')?.getAttribute('d');
    unmount();
    return north;
  };
  expect(place('rtl')).toBe(place('ltr'));
});

it('gives each lane what happened on it', () => {
  const { container } = draw(
    <Lanes
      label="Week 2"
      from={0}
      to={7 * day}
      ticks={[{ at: 0, label: 'Mon' }]}
      lanes={[
        {
          id: 'replies',
          name: 'Replies',
          detail: 'r/bim',
          pieces: [{ from: 0, to: day, tone: 'agent', kind: 'bar', label: 'Allowed' }],
          events: [{ id: 'a', at: day, tone: 'ours', kind: 'ring', label: 'Held on Tuesday' }],
        },
      ]}
      words={{ lane: 'Stream', what: 'What happened' }}
      survey={{ from: [{ source: 'Our own records' }] }}
    />,
  );
  expect(rowsOf(container)[1]).toEqual(['Replies, r/bim', 'Allowed. Held on Tuesday']);
});
