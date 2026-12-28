import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { pieces, plan, release } from '../../gallery/diagrams.tsx';
import { FlowDiagram, LinkMap, type LinkMapProps } from '../../src/diagrams/index.ts';
import { draw, rowsOf } from '../charts/draw.tsx';

const words = { nearer: 'Nearer', further: 'Further', whole: 'All of it', save: 'Save as a picture' };
const survey = { from: [{ source: 'Plan items', date: 'week 2' }] };
const props: LinkMapProps = {
  ...plan,
  label: 'The strategy map',
  heads: { node: 'Part', what: 'What it is', leads: 'Leads to' },
  survey,
};

it('gives each node a button, and the same nodes and links as a table', () => {
  const { container } = draw(<LinkMap {...props} />);
  expect(screen.getAllByRole('button')).toHaveLength(plan.nodes.length);
  expect(screen.getByTestId('node-bim').getAttribute('aria-label')).toBe('r/bim, By hand');
  expect(rowsOf(container)).toContainEqual(['Search', '940 clicks', 'mrfix.example, The docs repository']);
  expect(screen.getByText('Plan items · week 2')).toBeDefined();
});

it('lights what a chosen node is connected to, and lets go at a second press', () => {
  const onChoose = vi.fn();
  const { container } = draw(<LinkMap {...props} onChoose={onChoose} />);
  const pale = () => container.querySelectorAll('g[opacity="0.28"]').length;
  expect(pale()).toBe(0);
  fireEvent.click(screen.getByTestId('node-directory'));
  expect(screen.getByTestId('node-directory').getAttribute('aria-pressed')).toBe('true');
  // Nine nodes and ten links are not on its way.
  expect(pale()).toBe(9 + 10);
  fireEvent.click(screen.getByTestId('node-directory'));
  expect(pale()).toBe(0);
  expect(onChoose.mock.calls).toEqual([['directory'], [null]]);
});

it('goes nearer and further, and to all of it, which then is whole in its window', () => {
  const { container } = draw(<LinkMap {...props} words={words} />);
  const width = () => Number(container.querySelector('[role=img] svg')?.getAttribute('width'));
  // react-native-web keeps the listener of a layout on its element: the window is less than half as wide.
  act(() => {
    for (const element of container.querySelectorAll('div'))
      (element as unknown as { __reactLayoutHandler?: (event: object) => void }).__reactLayoutHandler?.({
        nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 300 } },
      });
  });
  // It opens so that it can be read, and a bar says that it goes on.
  expect(width()).toBeGreaterThan(360);
  expect(screen.getByTestId('diagram-goes-on')).toBeDefined();
  const opened = width();
  fireEvent.click(screen.getByRole('button', { name: 'Nearer' }));
  expect(width()).toBeGreaterThan(opened);
  const all = screen.getByRole('button', { name: 'All of it' });
  fireEvent.click(all);
  expect(width()).toBeCloseTo(360);
  expect(screen.queryByTestId('diagram-goes-on')).toBeNull();
  expect(all.getAttribute('aria-disabled')).toBe('true');
});

it('goes further away than all of it, where there is room', () => {
  const { container } = draw(<LinkMap {...props} words={words} />);
  const width = () => Number(container.querySelector('[role=img] svg')?.getAttribute('width'));
  const whole = width();
  fireEvent.click(screen.getByRole('button', { name: 'Further' }));
  expect(width()).toBeLessThan(whole);
});

it('saves the drawing that is on screen, with its source', () => {
  const onSave = vi.fn<(picture: string) => void>();
  draw(<LinkMap {...props} words={words} onSave={onSave} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save as a picture' }));
  const picture = onSave.mock.calls[0]?.[0] ?? '';
  expect(picture.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
  expect(picture).toContain('id="node-directory"');
  expect(picture).toContain('Plan items · week 2');
});

it('is a line of words on a phone', () => {
  draw(<LinkMap {...props} form="words" words={words} />);
  expect(screen.getByText('The strategy map')).toBeDefined();
  expect(screen.queryByRole('button')).toBeNull();
});

it('reads a flow as steps, and opens one', () => {
  const onOpen = vi.fn();
  const { container } = draw(
    <FlowDiagram
      flow={release}
      title="How a post leaves"
      label="The flow"
      heads={{ step: 'Step', what: 'What', next: 'Then' }}
      survey={survey}
      onOpen={onOpen}
    />,
  );
  expect(screen.getByRole('heading', { name: 'How a post leaves' })).toBeDefined();
  expect(rowsOf(container)).toContainEqual(['A person?', '', 'yes: Your yes, no: Record']);
  fireEvent.click(screen.getByTestId('node-checks'));
  expect(onOpen).toHaveBeenCalledWith('checks');
});

const piece = (id: string) => pieces.find((each) => each.id === id)?.node;

it('says a query with its numbers, and that one is too small to give', () => {
  const { container } = draw(piece('keywords'));
  expect(screen.getByRole('button', { name: /^plan review software, position 14/ })).toBeDefined();
  expect(rowsOf(container)).toContainEqual([
    'find clashes in drawings',
    'Clash detection',
    '22',
    '1200',
    'too few to give',
  ]);
});

it('keeps a community that nobody has looked at in the table and off the map', () => {
  const { container } = draw(piece('community'));
  expect(screen.queryByTestId('node-unknown')).toBeNull();
  expect(rowsOf(container)).toContainEqual(['Revit users', 'nobody has read its rules yet']);
});

it('names what each part of the relationship graph is joined to', () => {
  const { container } = draw(piece('relationships'));
  expect(rowsOf(container)).toContainEqual(['Rivals', '', 'MrFix, Sheetwise, Draftline, Planchecker']);
});
