/** Tables, lists, trees, steps, and the blocks of text. */
import { fireEvent, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  AgentTree,
  Button,
  Card,
  Col,
  type Column,
  Compared,
  Empty,
  Facts,
  jsonParts,
  List,
  ListRow,
  LongList,
  MainAside,
  NavItem,
  Progress,
  RunTree,
  Table,
  Tabs,
  Text,
  Timeline,
  treeLines,
  UrgencyChip,
  Way,
} from '../src/index.ts';
import { draw, expectClean, readings } from './draw.tsx';

interface Row {
  id: string;
  name: string;
  posts: number;
}
const rows: readonly Row[] = [
  { id: 'a', name: 'Hacker News', posts: 31 },
  { id: 'b', name: 'Dev.to', posts: 12 },
];
const columns: readonly Column<Row>[] = [
  { key: 'name', head: 'Place', cell: (row) => row.name },
  { key: 'posts', head: 'Posts', numeric: true, sorts: true, cell: (row) => String(row.posts) },
  { key: 'acts', head: 'Acts', quiet: true, cell: () => <Button label="Open" />, text: () => '' },
];
const sortWords = { by: 'Sort by', ascending: 'Smallest first', descending: 'Largest first', close: 'Close' };
const table = {
  label: 'Places',
  columns,
  rows,
  keyOf: (row: Row) => row.id,
  anchorOf: (row: Row) => `venue-${row.id}`,
};

it('keeps a column in the footer of a card inside the card, so that its words wrap', () => {
  draw(
    <Card
      title="The week"
      footer={
        <Col anchor="under">
          <Text>A sentence that is wider than the card.</Text>
          <Button label="Open it" />
        </Col>
      }
    >
      <Col anchor="over" />
    </Card>,
  );
  const width = (name: string) => getComputedStyle(screen.getByTestId(name)).maxWidth;
  expect(width('under')).toBe('100%');
  // One in a column takes the width of the column already.
  expect(width('over')).not.toBe('100%');
});

it('is a table with heads, rows and a first cell that opens the row', async () => {
  const open = vi.fn();
  const sort = vi.fn();
  const { container, registry } = draw(
    <Table
      {...table}
      onOpen={open}
      selected="b"
      sort={{ by: { key: 'posts', direction: 'descending' }, onChange: sort, words: sortWords }}
      totals={{ posts: '43' }}
    />,
  );
  const drawn = screen.getByRole('table', { name: 'Places' });
  expect(
    within(drawn)
      .getAllByRole('columnheader')
      .map((head) => head.textContent),
  ).toEqual(['Place', 'Posts', 'Acts']);
  expect(within(drawn).getAllByRole('row')).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: 'Dev.to' }));
  expect(open).toHaveBeenCalledWith(rows[1]);
  expect(screen.getByRole('button', { name: 'Dev.to' }).getAttribute('aria-current')).toBe('true');
  expect(screen.getByRole('button', { name: 'Hacker News' }).getAttribute('aria-current')).toBeNull();
  expect(screen.getByRole('columnheader', { name: 'Posts' }).getAttribute('aria-sort')).toBe('descending');
  fireEvent.click(screen.getByRole('button', { name: 'Posts' }));
  expect(sort).toHaveBeenCalledWith({ key: 'posts', direction: 'ascending' });
  expect(readings(registry, 'table')).toEqual([
    {
      kind: 'table',
      table: {
        label: 'Places',
        columns: ['Place', 'Posts', 'Acts'],
        rows: [
          { testId: 'venue-a', cells: ['Hacker News', '31', ''] },
          { testId: 'venue-b', cells: ['Dev.to', '12', ''] },
        ],
      },
    },
  ]);
  expect(registry.byTestId('venue-a')?.label).toBe('Hacker News');
  expect(
    registry
      .all()
      .filter((one) => one.kind === 'column')
      .map((one) => one.label),
  ).toEqual(['Place', 'Posts', 'Acts']);
  await expectClean(container);
});

it('is a list of cards on a phone, with the head of each column beside its value', async () => {
  const { container } = draw(<Table {...table} hrefOf={(row) => `/venues/${row.id}`} />, { width: 'phone' });
  expect(screen.queryByRole('table')).toBeNull();
  const [first] = within(screen.getByRole('list', { name: 'Places' })).getAllByRole('listitem');
  expect(first?.textContent).toBe('Hacker NewsPosts31Open');
  expect(screen.getByRole('link', { name: 'Hacker News' }).getAttribute('href')).toBe('/venues/a');
  await expectClean(container);
});

it('is sorted on a phone too, by a field over the cards', () => {
  const sort = vi.fn();
  draw(
    <Table
      {...table}
      sort={{ by: { key: 'posts', direction: 'descending' }, onChange: sort, words: sortWords }}
    />,
    { width: 'phone' },
  );
  const field = screen.getByLabelText<HTMLSelectElement>('Sort by');
  expect([...field.options].map((option) => option.text)).toEqual(['Posts']);
  expect(screen.getByText('Largest first')).toBeDefined();
  fireEvent.change(field, { target: { value: 'posts' } });
  expect(sort).toHaveBeenLastCalledWith({ key: 'posts', direction: 'descending' });
  fireEvent.click(screen.getByRole('button', { name: 'Smallest first' }));
  expect(sort).toHaveBeenLastCalledWith({ key: 'posts', direction: 'ascending' });
});

it('gives the title of a row the 44 points of a finger on a phone', () => {
  draw(
    <>
      <List label="The queue">
        <ListRow title="One" onPress={() => {}} />
      </List>
      <Table {...table} onOpen={() => {}} />
      <RunTree
        label="Steps"
        nodes={[{ key: 'a', label: 'draft.write', stateLabel: 'Done' }]}
        onOpen={() => {}}
      />
    </>,
    { width: 'phone' },
  );
  for (const name of ['One', 'Dev.to', 'draft.write'])
    expect(getComputedStyle(screen.getByRole('button', { name })).minHeight).toBe('44px');
  // What it reaches out by is its own padding, so a title of two lines does not lie over what is under it.
  const { paddingTop, marginTop } = getComputedStyle(screen.getByRole('button', { name: 'Dev.to' }));
  expect([paddingTop, marginTop]).toEqual(['10px', '-10px']);
});

it('has rows of its shape while it waits, and says when there is nothing', () => {
  const { again } = draw(<Table {...table} rows={[]} loading empty={<Empty>Nothing yet.</Empty>} />);
  expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
  expect(screen.queryByText('Nothing yet.')).toBeNull();
  again(<Table {...table} rows={[]} empty={<Empty>Nothing yet.</Empty>} />);
  expect(screen.getByText('Nothing yet.')).toBeDefined();
  expect(screen.queryByRole('table')).toBeNull();
});

it('goes through a list with J, K and the arrows, and not while somebody types', () => {
  draw(
    <List label="The queue">
      {['One', 'Two', 'Three'].map((title) => (
        <ListRow key={title} title={title} onPress={() => {}} trail={<Button label={`Act on ${title}`} />} />
      ))}
      <input aria-label="A field" />
    </List>,
  );
  const row = (name: string) => screen.getByRole('button', { name });
  row('One').focus();
  const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
  press('j');
  expect(document.activeElement).toBe(row('Two'));
  press('ArrowDown');
  press('j');
  expect(document.activeElement).toBe(row('Three'));
  press('k');
  expect(document.activeElement).toBe(row('Two'));
  const field = screen.getByLabelText('A field');
  field.focus();
  press('k');
  expect(document.activeElement).toBe(field);
});

it('draws only the rows of a long list that are near', () => {
  draw(
    <LongList
      label="Events"
      items={Array.from({ length: 500 }, (_, place) => place)}
      keyOf={String}
      row={(item) => <ListRow title={`Event ${item}`} />}
    />,
  );
  const drawn = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem').length;
  expect(drawn).toBeGreaterThan(0);
  expect(drawn).toBeLessThan(100);
});

it('is links where a tab is a page, and tabs where it is not', () => {
  const change = vi.fn();
  const items = [
    { key: 'a', label: 'Page' },
    { key: 'b', label: 'Checks', count: '3' },
  ];
  const { again } = draw(<Tabs label="Parts" items={items} current="a" onChange={change} />);
  const checks = screen.getByRole('tab', { name: /Checks/ });
  expect(checks.getAttribute('aria-selected')).toBe('false');
  screen.getByRole('tab', { name: 'Page' }).focus();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Page' }), { key: 'ArrowRight' });
  expect(document.activeElement).toBe(checks);
  fireEvent.click(checks);
  expect(change).toHaveBeenCalledWith('b');
  again(<Tabs label="Parts" items={items.map((item) => ({ ...item, href: `/${item.key}` }))} current="b" />);
  expect(screen.getByRole('link', { name: /Checks/ }).getAttribute('aria-current')).toBe('page');
  expect(screen.queryByRole('tablist')).toBeNull();
});

it('says what the count of a menu item means', () => {
  draw(
    <NavItem
      label="Approvals"
      icon="approve"
      href="/approvals"
      count="4"
      hot
      countLabel="4 wait for your yes"
    />,
  );
  expect(screen.getByRole('link').textContent).toContain('4 wait for your yes');
});

it('says each state in words', async () => {
  const { container } = draw(
    <>
      <Facts items={[{ key: 'a', term: 'Place', value: 'Dev.to' }]} />
      <Timeline
        label="What happened"
        items={[{ key: 'a', when: '09:02', title: 'It went out', state: 'fair', stateLabel: 'Done' }]}
      />
      <Way
        label="The way"
        words={{ done: 'Done', now: 'Now', ahead: 'Not yet', failed: 'Failed' }}
        steps={[
          { key: 'a', label: 'Drafted', state: 'done' },
          { key: 'b', label: 'Your yes', state: 'now' },
        ]}
      />
      <Progress label="Budget" share={1.4} value="12 of 10" />
      <UrgencyChip urgency="needs_you" left="Left by Dana until Thursday">
        Needs you
      </UrgencyChip>
    </>,
  );
  expect(
    within(screen.getByRole('list', { name: 'What happened' })).getByRole('listitem').textContent,
  ).toContain('Done');
  // The word is printed, and not only said to a screen reader.
  const happened = within(screen.getByRole('list', { name: 'What happened' })).getByText('Done');
  expect(getComputedStyle(happened).position).not.toBe('absolute');
  const [drafted] = within(screen.getByRole('list', { name: 'The way' })).getAllByRole('listitem');
  expect(drafted?.querySelector('svg')).not.toBeNull();
  const now = within(screen.getByRole('list', { name: 'The way' })).getAllByRole('listitem')[1];
  expect(now?.getAttribute('aria-current')).toBe('step');
  expect(now?.textContent).toBe('Your yesNow');
  expect(screen.getByRole('progressbar', { name: 'Budget' }).getAttribute('aria-valuenow')).toBe('100');
  expect(screen.getByText('Left by Dana until Thursday')).toBeDefined();
  await expectClean(container);
});

it('puts a tree in rows', () => {
  const node = (key: string, children: Parameters<typeof treeLines>[0] = []) => ({
    key,
    label: key,
    stateLabel: 'Done',
    children,
  });
  const nodes = [node('a', [node('b', [node('c')]), node('d')])];
  expect(treeLines(nodes).map(({ node: { key }, level, last }) => [key, level, last])).toEqual([
    ['a', 0, true],
    ['b', 1, false],
    ['c', 2, true],
    ['d', 1, true],
  ]);
  const open = vi.fn();
  draw(<RunTree label="Steps" nodes={nodes} selected="b" onOpen={open} />);
  fireEvent.click(screen.getByRole('button', { name: 'd' }));
  expect(open).toHaveBeenCalledWith('d');
  expect(screen.getByRole('button', { name: 'b' }).getAttribute('aria-current')).toBe('true');
});

it('prints the state of each step that is not simply done, and draws all bars on one axis', () => {
  const nodes = [
    { key: 'a', label: 'draft.write', stateLabel: 'Done', took: '41 s', from: 0, to: 1 },
    {
      key: 'b',
      label: 'rule.list',
      stateLabel: 'Failed',
      state: 'foul' as const,
      took: '1 s',
      from: 0.2,
      to: 0.4,
    },
    { key: 'c', label: 'approval.ask', stateLabel: 'Waits', state: 'magenta' as const, detail: 'For Dana' },
  ];
  const drawn = draw(<RunTree label="Steps" nodes={nodes} />);
  expect(screen.getByRole('img', { name: 'Done' }).querySelector('svg')).not.toBeNull();
  expect(screen.getByText('Failed')).toBeDefined();
  expect(screen.getByText('Waits')).toBeDefined();
  // Each row ends the same: a track, and a time of one width, also where there is neither.
  const tracks = [...drawn.container.querySelectorAll<HTMLElement>('[data-track]')];
  expect(tracks).toHaveLength(3);
  const ends = tracks.map((track) => getComputedStyle(track.nextElementSibling as Element).width);
  expect(new Set(ends).size).toBe(1);
  drawn.unmount();
  // On a phone what a step is about is under its name.
  draw(<RunTree label="Steps" nodes={nodes} />, { width: 'phone' });
  expect(screen.getByText('For Dana')).toBeDefined();
});

it('draws who works for whom as lists in lists', () => {
  const card = (name: string) => ({ name, line: 'It reads.', state: 'live' as const, stateLabel: 'Working' });
  draw(
    <AgentTree
      label="Agents"
      branches={[{ key: 'p', card: card('Planner'), children: [{ key: 's', card: card('Scout') }] }]}
    />,
  );
  expect(within(screen.getByRole('list', { name: 'Planner' })).getByText('Scout')).toBeDefined();
});

it('marks what came and what went', () => {
  const { container, registry } = draw(
    <Compared
      parts={[
        { change: 'same', text: 'It is ' },
        { change: 'removed', text: 'best' },
        { change: 'added', text: 'good' },
      ]}
    />,
  );
  expect(container.querySelector('ins')?.textContent).toBe('good');
  expect(container.querySelector('del')?.textContent).toBe('best');
  expect(readings(registry, 'text')).toEqual([{ kind: 'text', testId: null, text: 'It is bestgood' }]);
});

it('colours JSON and changes no letter of it', () => {
  const value = { a: 'x: "y"', n: -1.5e3, on: true, none: null, list: [{ b: '' }] };
  const parts = jsonParts(value);
  expect(parts.map((part) => part.text).join('')).toBe(JSON.stringify(value, null, 2));
  expect(parts.filter((part) => part.kind === 'key').map((part) => part.text)).toEqual([
    '"a"',
    '"n"',
    '"on"',
    '"none"',
    '"list"',
    '"b"',
  ]);
  expect(parts.filter((part) => part.kind === 'name').map((part) => part.text)).toEqual([
    '-1500',
    'true',
    'null',
  ]);
});

it('puts an aside at the start, before the content that Tab then comes to, and under it where it is narrow', () => {
  const texts = (width: 'wide' | 'medium', side?: 'start') => {
    const { container, unmount } = draw(
      <MainAside aside={<Text>Menu</Text>} {...(side === undefined ? {} : { side })}>
        <Text>Content</Text>
      </MainAside>,
      { width },
    );
    const { textContent } = container;
    unmount();
    return textContent;
  };
  expect(texts('wide')).toBe('ContentMenu');
  expect(texts('wide', 'start')).toBe('MenuContent');
  expect(texts('medium', 'start')).toBe('ContentMenu');
});
