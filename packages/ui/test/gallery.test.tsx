/** Every piece in every state, by day and by night, on a wide window and on a phone. */
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Gallery, parts } from '../gallery/Gallery.tsx';
import { createAnchorRegistry, ThemeProvider } from '../src/index.ts';
import { expectClean } from './draw.tsx';

// The charts and the diagrams have tests of their own galleries.
const ours = parts.filter((part) => !part.name.startsWith('Chart') && !part.name.startsWith('Diagram'));

it('has parts with names of their own', () => {
  expect(new Set(parts.map((part) => part.name)).size).toBe(parts.length);
});

for (const { scheme, width } of [
  { scheme: 'day', width: 'wide' },
  { scheme: 'night', width: 'phone' },
] as const) {
  it.each(ours.map((part) => [part.name, part] as const))(
    `draws %s, ${scheme} and ${width}`,
    async (_, part) => {
      const { container } = render(
        <ThemeProvider scheme={scheme} width={width} still>
          <Gallery registry={createAnchorRegistry()} only={[part]} />
        </ThemeProvider>,
      );
      await expectClean(container);
    },
  );
}
