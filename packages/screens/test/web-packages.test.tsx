/** The packages of Expo load in a component test as they do in a browser: scripts/vitest-web-setup.ts. */
import { fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { expect, it } from 'vitest';

function Counter() {
  const [count, setCount] = useState(0);
  return (
    <Pressable role="button" onPress={() => setCount(count + 1)}>
      <Text>{`Pressed ${count}`}</Text>
    </Pressable>
  );
}

it('draws a component of React Native as a page', async () => {
  const { container } = render(<Counter />);
  fireEvent.click(screen.getByRole('button', { name: 'Pressed 0' }));
  expect(screen.getByRole('button', { name: 'Pressed 1' })).toBeDefined();
  const { violations } = await axe.run(container, { rules: { region: { enabled: false } } });
  expect(violations).toEqual([]);
});

it('takes the page away after a test, and gives a link its address', () => {
  expect(document.body.textContent).toBe('');
  render(<Link href="/today">Today</Link>);
  expect(screen.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe('/today');
});

it.each([
  ['expo-constants', () => import('expo-constants')],
  ['expo-linking', () => import('expo-linking')],
  ['expo-localization', () => import('expo-localization')],
  ['expo-notifications', () => import('expo-notifications')],
  ['expo-crypto', () => import('expo-crypto')],
])('loads %s, whose modules are written for a bundler', async (_name, load) => {
  expect(Object.keys(await load()).length).toBeGreaterThan(0);
});
