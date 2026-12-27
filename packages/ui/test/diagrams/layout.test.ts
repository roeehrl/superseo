import { expect, it } from 'vitest';
import { plan, release } from '../../gallery/diagrams.tsx';
import {
  arrange,
  connectedTo,
  type DiagramLink,
  type Flow,
  grouped,
  heightOf,
  problemsOf,
  relationshipShapes,
} from '../../src/diagrams/index.ts';

const link = (from: string, to: string): DiagramLink => ({ id: `${from}-${to}`, from, to });
const boxes = (...ids: string[]) => ids.map((id) => ({ id, w: 120, h: 40 }));

it('puts each node after what leads to it, and a long line beside the nodes between', () => {
  const { nodes, links } = arrange(boxes('a', 'b', 'c'), [link('a', 'b'), link('b', 'c'), link('a', 'c')]);
  expect(['a', 'b', 'c'].map((id) => nodes.get(id)?.column)).toEqual([0, 1, 2]);
  const between = nodes.get('b');
  const level = links.get('a-c') ?? [];
  level.slice(1).forEach((to, index) => {
    const from = level[index] ?? to;
    if (between === undefined || from[1] !== to[1]) return;
    const crosses =
      from[0] < between.x + between.w &&
      to[0] > between.x &&
      from[1] > between.y &&
      from[1] < between.y + between.h;
    expect(crosses).toBe(false);
  });
});

it('ends on a circle, and takes the line back under everything', () => {
  const { nodes, links, height } = arrange(boxes('a', 'b'), [link('a', 'b'), link('b', 'a')]);
  expect(nodes.get('b')?.column).toBe(1);
  const lowest = Math.max(...(links.get('b-a') ?? []).map(([, y]) => y));
  expect(lowest).toBeGreaterThan(Math.max(...[...nodes.values()].map(({ y, h }) => y + h)));
  expect(lowest).toBeLessThanOrEqual(height);
});

it('never lets two nodes overlap, and draws the same every time', () => {
  const many = Array.from({ length: 30 }, (_, index) => `n${index}`);
  const joined = many.slice(1).map((id, index) => link(many[Math.floor(index / 3)] ?? 'n0', id));
  const first = arrange(boxes(...many), joined);
  const all = [...first.nodes.values()];
  for (const [index, a] of all.entries()) {
    for (const b of all.slice(index + 1)) {
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    }
  }
  expect(arrange(boxes(...many), joined)).toEqual(first);
});

it('leaves out a line to a node that is not there', () => {
  expect(arrange(boxes('a'), [link('a', 'gone'), link('a', 'a')]).links.size).toBe(0);
  expect(arrange([], []).nodes.size).toBe(0);
});

it('follows what a node is connected to, up and down, and not sideways', () => {
  const lit = connectedTo('directory', plan.links);
  expect([...lit.nodes].sort()).toEqual(['answers', 'directory', 'leads', 'listing', 'studios']);
  expect(lit.links.has('answers-site')).toBe(false);
});

it('groups what does not fit, says how many, and never hides the chosen one', () => {
  const nodes = Array.from({ length: 9 }, (_, index) => ({
    id: `p${index}`,
    title: `Place ${index}`,
    kind: 'platform' as const,
    column: 'places',
  }));
  const links = nodes.map(({ id }) => link('start', id));
  const title = (_column: string, count: number) => `${count} more`;
  const small = grouped(nodes, links, { most: 4, keep: 'p8', title });
  expect(small.nodes.map(({ id }) => id)).toEqual(['p0', 'p1', 'p8', 'group-places']);
  expect(small.nodes.at(-1)).toMatchObject({ title: '6 more', holds: 6 });
  expect(small.links.filter(({ to }) => to === 'group-places')).toHaveLength(1);
  expect(grouped(nodes, links, { most: 4, open: ['places'], title }).nodes).toHaveLength(9);
});

it('keeps the rules of a flow', () => {
  expect(problemsOf(release, 64)).toEqual([]);
});

it('names what breaks a rule of a flow', () => {
  const card = { w: 100, h: 60, kind: 'platform' as const };
  const flow: Flow = {
    width: 600,
    height: 200,
    cards: [
      { id: 'a', x: 0, y: 60, title: 'A', ...card },
      { id: 'b', x: 200, y: 60, title: 'B', ...card },
      { id: 'c', x: 400, y: 60, title: 'C', ...card },
      { id: 'd', x: 450, y: 80, title: 'Words that need far more room than there is here', ...card, h: 20 },
    ],
    edges: [
      { id: 'through', from: 'a', to: 'c' },
      { id: 'lost', from: 'a', to: 'gone' },
    ],
  };
  const problems = problemsOf(flow);
  expect(problems).toContain('arrow through crosses card b');
  expect(problems).toContain('arrow lost joins a card that is not there');
  expect(problems).toContain('cards c and d overlap');
  expect(problems).toContain('card d is too low for its words');
});

it('knows the height that words need', () => {
  const card = { id: 'a', x: 0, y: 0, w: 160, kind: 'platform' as const, title: 'Draft' };
  expect(heightOf({ ...card, text: 'by an agent that reads the plan and the facts first' })).toBeGreaterThan(
    heightOf(card),
  );
});

it('sets the names around a middle apart', () => {
  const ids = Array.from({ length: 24 }, (_, index) => `n${index}`);
  const { rooms } = relationshipShapes(
    'n0',
    ids.map((id) => ({ id, title: `Name of ${id}`, kind: 'platform' })),
    ids.slice(1).map((id, index) => link(index < 4 ? 'n0' : `n${(index % 4) + 1}`, id)),
  );
  const all = [...rooms.values()];
  for (const [index, a] of all.entries()) {
    for (const b of all.slice(index + 1)) {
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1).toBe(false);
    }
  }
});
