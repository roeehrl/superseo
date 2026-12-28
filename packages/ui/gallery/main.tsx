import '../fonts/web/fonts.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  createAnchorRegistry,
  NavigateProvider,
  type Scheme,
  Segments,
  ThemeProvider,
} from '../src/index.ts';
import { Gallery, parts } from './Gallery.tsx';

const asked = new URLSearchParams(location.search);
const registry = createAnchorRegistry();
const only = asked.get('part');
// The check reads the page through it, as an agent's `look` would.
Object.assign(globalThis, { registry });

function Page() {
  const [scheme, setScheme] = useState<Scheme>(asked.get('scheme') === 'night' ? 'night' : 'day');
  const [direction, setDirection] = useState<'ltr' | 'rtl'>(asked.get('dir') === 'rtl' ? 'rtl' : 'ltr');
  return (
    <ThemeProvider scheme={scheme} direction={direction} language="en">
      <NavigateProvider navigate={(href) => history.replaceState(null, '', `#${href}`)}>
        <Gallery
          registry={registry}
          {...(only === null ? {} : { only: parts.filter((part) => part.name === only) })}
          actions={
            <>
              <Segments
                label="Theme"
                options={[
                  { value: 'day', label: 'Day' },
                  { value: 'night', label: 'Night' },
                ]}
                value={scheme}
                onChange={setScheme}
              />
              <Segments
                label="Direction"
                options={[
                  { value: 'ltr', label: 'Left to right' },
                  { value: 'rtl', label: 'Right to left' },
                ]}
                value={direction}
                onChange={setDirection}
              />
            </>
          }
        />
      </NavigateProvider>
    </ThemeProvider>
  );
}

const root = document.getElementById('root');
if (root === null) throw new Error('The page has no root');
createRoot(root).render(<Page />);
