/**
 * The phone's side of `#platform`, drawn through react-native-web: what it is given and what it answers. A real
 * phone draws it with its own parts.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { TextStyle } from 'react-native';
import { expect, it, vi } from 'vitest';
import { ThemeProvider } from '../src/index.ts';
import { Choice } from '../src/platform/native/Choice.tsx';
import { Label } from '../src/platform/native/Label.tsx';
import { Moment } from '../src/platform/native/Moment.tsx';
import { Overlay } from '../src/platform/native/Overlay.tsx';

vi.mock('expo-font', () => ({ useFonts: () => [true, null] }));

const text: TextStyle = { fontSize: 16 };
const shared = {
  id: 'a',
  label: 'Place',
  labelledBy: undefined,
  describedBy: undefined,
  invalid: false,
  disabled: false,
  box: {},
  text,
};

it('chooses from a list that comes up from the bottom', () => {
  const change = vi.fn();
  render(
    <ThemeProvider width="phone" still>
      <Choice
        {...shared}
        options={[
          { value: 'hn', label: 'Hacker News' },
          { value: 'dev', label: 'Dev.to' },
        ]}
        value={null}
        onChange={change}
        empty="Choose a place"
        close="Close"
      />
    </ThemeProvider>,
  );
  const choice = screen.getByRole('combobox', { name: 'Place' });
  expect(choice.textContent).toBe('Choose a place');
  fireEvent.click(choice);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Dev.to' }));
  expect(change).toHaveBeenCalledWith('dev');
  expect(screen.queryByRole('menu')).toBeNull();
});

it('takes digits for a day, and tells it when it is one', () => {
  const change = vi.fn();
  function Day() {
    const [value, setValue] = useState('');
    return (
      <Moment
        {...shared}
        label="Day"
        kind="date"
        value={value}
        onChange={(now) => {
          change(now);
          setValue(now);
        }}
        min="2027-01-12"
        max={undefined}
      />
    );
  }
  render(<Day />);
  const day = screen.getByLabelText('Day');
  const type = (value: string) => fireEvent.change(day, { target: { value } });
  type('202701');
  expect(day).toHaveProperty('value', '2027-01');
  type('20270114');
  expect(day).toHaveProperty('value', '2027-01-14');
  type('2027-01-1');
  expect(day).toHaveProperty('value', '2027-01-1');
  type('20270111');
  expect(change.mock.calls).toEqual([[''], ['2027-01-14'], [''], ['']]);
});

it('is a layer of the system that Back closes', () => {
  const close = vi.fn();
  const layer = (open: boolean) => (
    <Overlay open={open} onClose={close} role="dialog" label="A dialog" scrim="transparent" top={0} loose>
      <Label id="b" field={undefined} style={text}>
        Words
      </Label>
    </Overlay>
  );
  const { rerender } = render(layer(true));
  expect(screen.getByText('Words')).toBeDefined();
  fireEvent.keyUp(document.body, { key: 'Escape' });
  expect(close).toHaveBeenCalled();
  rerender(layer(false));
  expect(screen.queryByText('Words')).toBeNull();
});
