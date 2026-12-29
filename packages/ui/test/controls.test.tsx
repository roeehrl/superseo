/** What is pressed, filled in and chosen: by pointer, by keyboard and by its name. */
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { typedMoment } from '../src/field/choice.ts';
import {
  Button,
  Checkbox,
  DateInput,
  Field,
  IconButton,
  Input,
  isMoment,
  Link,
  NavigateProvider,
  Note,
  Radios,
  Segments,
  Select,
  Switch,
  Textarea,
} from '../src/index.ts';
import { draw, expectClean } from './draw.tsx';

describe('a button', () => {
  it('is pressed by pointer, by Enter and by Space, and has its test id', async () => {
    const press = vi.fn();
    draw(<Button label="Approve and send" kind="primary" onPress={press} anchor="approve" />);
    const button = screen.getByRole('button', { name: 'Approve and send' });
    expect(button.getAttribute('data-testid')).toBe('approve');
    await userEvent.click(button);
    button.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(press).toHaveBeenCalledTimes(3);
  });

  it('does nothing while it is off or busy, and says why it is off', async () => {
    const press = vi.fn();
    const { container } = draw(
      <>
        <Button label="Pause" disabled reason="Needs an admin" onPress={press} />
        <Button label="Sending" busy onPress={press} />
      </>,
    );
    const off = screen.getByRole('button', { name: 'Pause' });
    expect(off.getAttribute('aria-disabled')).toBe('true');
    const why = document.getElementById(off.getAttribute('aria-describedby') ?? '');
    expect(why?.textContent).toBe('Needs an admin');
    const busy = screen.getByRole('button', { name: 'Sending' });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.querySelector('svg')).not.toBeNull();
    fireEvent.click(off);
    fireEvent.click(busy);
    expect(press).not.toHaveBeenCalled();
    await expectClean(container);
  });

  it('keeps disabled ghost and danger buttons visibly framed, and busy buttons distinct', async () => {
    const { container } = draw(
      <>
        <Button label="Remove ghost" kind="ghost" disabled onPress={() => {}} />
        <Button label="Remove danger" kind="danger" disabled onPress={() => {}} />
        <Button label="Saving danger" kind="danger" busy onPress={() => {}} />
        <IconButton icon="x" label="Closing" kind="danger" busy onPress={() => {}} />
      </>,
    );
    const ghost = screen.getByRole('button', { name: 'Remove ghost' });
    const danger = screen.getByRole('button', { name: 'Remove danger' });
    const saving = screen.getByRole('button', { name: 'Saving danger' });
    const closing = screen.getByRole('button', { name: 'Closing' });
    expect(ghost.style.borderColor).not.toBe('transparent');
    expect(ghost.style.backgroundColor).not.toBe('transparent');
    expect(danger.style.borderColor).not.toBe('transparent');
    expect(saving.style.borderColor).not.toBe(danger.style.borderColor);
    expect(saving.querySelector('svg')).not.toBeNull();
    expect(closing.querySelector('svg')).not.toBeNull();
    await expectClean(container);
  });

  it('says that it is pressed or open, and an icon alone has a name', () => {
    draw(
      <>
        <Button label="Power mode" pressed />
        <Button label="Acts" expanded />
        <IconButton icon="x" label="Close" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Power mode', pressed: true })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Acts', expanded: true })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Close' }).getAttribute('title')).toBe('Close');
  });

  it('is told apart by its name where a table draws the same word in each row', () => {
    draw(<Button label="Manage" name="Manage LinkedIn" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Manage LinkedIn' }).textContent).toBe('Manage');
  });

  it('is as high and as wide as a finger on a phone', () => {
    draw(<Button label="Yes" size="small" />, { width: 'phone' });
    expect(screen.getByRole('button').style.minHeight).toBe('44px');
    expect(screen.getByRole('button').style.minWidth).toBe('44px');
  });
});

describe('a link', () => {
  it('has a real address, and the app takes an ordinary click on it', () => {
    const navigate = vi.fn();
    draw(
      <NavigateProvider navigate={navigate}>
        <Button label="The queue" href="/queue" />
        <Link href="/today">Today</Link>
        <Link href="https://example.com/a">Outside</Link>
      </NavigateProvider>,
    );
    const button = screen.getByRole('link', { name: 'The queue' });
    expect(button.getAttribute('href')).toBe('/queue');
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('link', { name: 'Today' }));
    expect(navigate.mock.calls).toEqual([['/queue'], ['/today']]);
    // With a key held the browser opens a tab of its own.
    fireEvent.click(button, { metaKey: true });
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('link', { name: 'Outside' }).getAttribute('rel')).toContain('noopener');
    expect(screen.getByRole('link', { name: 'Outside' }).getAttribute('target')).toBe('_blank');
  });

  it('forwards lang to the rendered anchor element', () => {
    draw(
      <NavigateProvider navigate={vi.fn()}>
        <Link href="https://example.com/cancel" lang="he">
          {'ביטול עסקה'}
        </Link>
      </NavigateProvider>,
    );
    expect(screen.getByRole('link', { name: 'ביטול עסקה' }).getAttribute('lang')).toBe('he');
  });
});

describe('a field', () => {
  function Name() {
    const [value, setValue] = useState('');
    return (
      <Field label="Name" hint="As people see it." error={value === 'x' ? 'Too short.' : undefined}>
        <Input value={value} onChange={setValue} anchor="name" />
      </Field>
    );
  }

  it('is called by its label, described by its hint, and says what is wrong', async () => {
    const { container, registry } = draw(<Name />);
    const input = screen.getByLabelText('Name');
    const described = () =>
      (input.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent);
    expect(described()).toEqual(['As people see it.']);
    await userEvent.type(input, 'x');
    expect(screen.getByRole('alert').textContent).toBe('Too short.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(described()).toEqual(['Too short.', 'As people see it.']);
    expect(registry.byTestId('name')?.field()).toEqual({ kind: 'text', value: 'x' });
    await expectClean(container);
  });

  it('never tells anybody what a secret holds, including multiline secret textareas', () => {
    const change = vi.fn();
    const { registry } = draw(
      <>
        <Field label="Key">
          <Input value="sk-very-secret" onChange={() => {}} secret anchor="key" />
        </Field>
        <Field label="Private key">
          <Textarea
            value={'-----BEGIN KEY-----\nsecret-body'}
            onChange={change}
            secret
            mono
            anchor="private-key"
          />
        </Field>
      </>,
    );
    expect(screen.getByLabelText('Key').getAttribute('type')).toBe('password');
    expect(registry.byTestId('key')?.field()).toBeNull();
    const area = screen.getByLabelText<HTMLTextAreaElement>('Private key');
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.getAttribute('autocomplete')).toBe('off');
    expect(area.value).toBe('-----BEGIN KEY-----\nsecret-body');
    fireEvent.change(area, { target: { value: 'line-1\nline-2' } });
    expect(change).toHaveBeenCalledWith('line-1\nline-2');
    expect(registry.byTestId('private-key')?.field()).toBeNull();
    expect(JSON.stringify(registry.read())).not.toContain('sk-very');
    expect(JSON.stringify(registry.read())).not.toContain('secret-body');
  });

  it('announces foul and watch notes as alerts when told', () => {
    draw(
      <>
        <Note state="foul" title="Failed" told anchor="foul" />
        <Note state="watch" title="Changed" told anchor="watch" />
        <Note state="plain" title="Saved" told anchor="plain" />
      </>,
    );
    expect(screen.getByTestId('foul').getAttribute('role')).toBe('alert');
    expect(screen.getByTestId('watch').getAttribute('role')).toBe('alert');
    expect(screen.getByTestId('plain').getAttribute('role')).toBe('status');
  });

  it('is sent with Enter, but not from a text of several lines', () => {
    const submit = vi.fn();
    draw(
      <>
        <Input label="Search" value="a" onChange={() => {}} onSubmit={submit} />
        <Textarea label="Text" value="a" onChange={() => {}} />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('Search'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByLabelText('Text'), { key: 'Enter' });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Text').tagName).toBe('TEXTAREA');
  });

  it('is off with the field around it', () => {
    draw(
      <Field label="Plan" disabled>
        <Input value="Team" onChange={() => {}} />
      </Field>,
    );
    expect(
      screen.getByLabelText('Plan').hasAttribute('readonly') ||
        screen.getByLabelText('Plan').hasAttribute('disabled'),
    ).toBe(true);
  });

  it('takes one of a list, and publishes the word and not the key', () => {
    const change = vi.fn();
    const { registry } = draw(
      <Field label="Place">
        <Select
          options={[
            { value: 'hn', label: 'Hacker News' },
            { value: 'dev', label: 'Dev.to' },
          ]}
          value="hn"
          onChange={change}
          closeLabel="Close"
          anchor="place"
        />
      </Field>,
    );
    const select = screen.getByLabelText('Place');
    expect(select.style.appearance).toBe('none');
    expect(select.parentElement?.querySelector('[aria-hidden="true"]')).not.toBeNull();
    fireEvent.change(select, { target: { value: 'dev' } });
    expect(change).toHaveBeenCalledWith('dev');
    expect(registry.byTestId('place')?.field()).toEqual({ kind: 'choice', value: 'Hacker News' });
  });

  it('takes a day and a time', () => {
    const change = vi.fn();
    draw(
      <>
        <DateInput label="Day" value="2027-01-14" onChange={change} min="2027-01-12" />
        <DateInput label="Time" kind="time" value="" onChange={change} />
      </>,
    );
    expect(screen.getByLabelText('Day').getAttribute('min')).toBe('2027-01-12');
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '09:30' } });
    expect(change).toHaveBeenCalledWith('09:30');
  });

  it('knows a day that exists', () => {
    expect(
      ['2027-02-28', '2027-02-30', '2027-13-01', '2027-2-1'].map((day) => isMoment('date', day)),
    ).toEqual([true, false, false, false]);
    expect(['23:59', '24:00', '9:30'].map((time) => isMoment('time', time))).toEqual([true, false, false]);
    expect(isMoment('date', '2027-01-11', '2027-01-12')).toBe(false);
    expect(typedMoment('date', '20270114')).toBe('2027-01-14');
    expect(typedMoment('date', '202701')).toBe('2027-01');
    expect(typedMoment('time', '0930')).toBe('09:30');
  });
});

describe('a choice', () => {
  function All() {
    const [view, setView] = useState('all');
    const [on, setOn] = useState(false);
    const [some, setSome] = useState<boolean | 'mixed'>('mixed');
    const [wait, setWait] = useState('24');
    return (
      <>
        <Segments
          label="Show"
          options={[
            { value: 'all', label: 'All', count: '12' },
            { value: 'mine', label: 'Mine' },
          ]}
          value={view}
          onChange={setView}
        />
        <Switch
          label="Research"
          on={on}
          onChange={setOn}
          detail="Agents that only read."
          anchor="switch-research"
        />
        <Checkbox label="Every place" checked={some} onChange={setSome} />
        <Field label="Wait" group>
          <Radios
            options={[
              { value: '0', label: 'At once' },
              { value: '24', label: 'A day' },
              { value: '48', label: 'Two days', disabled: true },
              { value: '168', label: 'A week' },
            ]}
            value={wait}
            onChange={setWait}
          />
        </Field>
      </>
    );
  }

  it('shows what holds, and changes it', async () => {
    const { container, registry } = draw(<All />);
    await userEvent.click(screen.getByRole('button', { name: 'Mine' }));
    expect(screen.getByRole('button', { name: 'Mine' }).getAttribute('aria-pressed')).toBe('true');
    const research = screen.getByRole('switch', { name: 'Research' });
    await userEvent.click(research);
    expect(research.getAttribute('aria-checked')).toBe('true');
    expect(registry.byTestId('switch-research')?.field()).toEqual({ kind: 'checkbox', value: 'true' });
    const every = screen.getByRole('checkbox', { name: 'Every place' });
    expect(every.getAttribute('aria-checked')).toBe('mixed');
    await userEvent.click(every);
    expect(every.getAttribute('aria-checked')).toBe('true');
    await expectClean(container);
  });

  it('uses 1px gaps instead of end borders so wrapped segments have clean dividers', () => {
    draw(
      <Segments
        label="Filter"
        anchor="filter-segments"
        options={[
          { value: 'one', label: 'Overview' },
          { value: 'two', label: 'Campaigns' },
          { value: 'three', label: 'Approvals' },
        ]}
        value="one"
        onChange={() => {}}
      />,
      { width: 'phone' },
    );
    const group = screen.getByRole('group', { name: 'Filter' });
    expect(group.style.flexWrap).toBe('wrap');
    expect(group.style.gap).toBe('1px');
    const buttons = screen.getAllByRole('button');
    for (const button of buttons) {
      expect(button.style.borderInlineEndWidth).toBe('');
      expect(button.style.flexGrow).toBe('1');
    }
  });

  it('goes through radio buttons with the arrows, past one that is off, and round', () => {
    draw(<All />);
    expect(screen.getByRole('radiogroup', { name: 'Wait' })).toBeDefined();
    const radio = (name: string) => screen.getByRole('radio', { name });
    expect(['At once', 'A day', 'A week'].map((name) => radio(name).tabIndex)).toEqual([-1, 0, -1]);
    radio('A day').focus();
    fireEvent.keyDown(radio('A day'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(radio('A week'));
    expect(radio('A week').getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(radio('A week'), { key: 'ArrowDown' });
    expect(radio('At once').getAttribute('aria-checked')).toBe('true');
  });
});
