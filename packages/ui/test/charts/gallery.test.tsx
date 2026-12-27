/** Every piece of the gallery, in both themes and in both directions, as a screen reader finds it. */
import { expect, it } from 'vitest';
import { pieces as charts } from '../../gallery/charts.tsx';
import { pieces as diagrams } from '../../gallery/diagrams.tsx';
import { draw, expectNoViolations } from './draw.tsx';

const all = [...charts, ...diagrams];

it('has an id of its own for each piece', () => {
  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
});

it.each(all.flatMap(({ id, node }) => (['day', 'night'] as const).map((scheme) => ({ id, scheme, node }))))(
  '$id is clean by $scheme',
  async ({ scheme, node }) => {
    const { container } = draw(node, { scheme, direction: scheme === 'night' ? 'rtl' : 'ltr' });
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.innerHTML).not.toContain('undefined');
    await expectNoViolations(container);
  },
);
