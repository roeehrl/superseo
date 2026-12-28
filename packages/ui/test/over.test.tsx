/** What lies over a page: dialogs, menus, the bar of an agent and its marks, and the frame of a phone. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useRef, useState } from 'react';
import { type HostInstance, View } from 'react-native';
import { describe, expect, it, vi } from 'vitest';
import {
  AgentBar,
  Button,
  Drawer,
  Input,
  isAsking,
  Marks,
  Menu,
  Modal,
  markShapes,
  OverlayInset,
  overlaysOpen,
  PhoneBody,
  PhoneHead,
  PhoneTabs,
  placeBeside,
  type ShownMark,
  Text,
} from '../src/index.ts';
import {
  arrowOf,
  circleOf,
  edgeToward,
  noteAside,
  noteBeside,
  outlineOf,
  strokeOf,
} from '../src/marks/shapes.ts';
import { day } from '../src/tokens/index.ts';
import { draw, expectClean } from './draw.tsx';

function Question({ confirm, strict = false }: { confirm: () => void; strict?: boolean }) {
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <Button label="Send" onPress={() => setOpen(true)} />
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        strict={strict}
        title="Send it to six people?"
        closeLabel="Close"
        footer={<Button label="Send to six people" kind="primary" onPress={confirm} />}
      >
        <Button label="Read it again" onPress={() => setInner(true)} />
        <Drawer open={inner} onClose={() => setInner(false)} title="The email" closeLabel="Close the email" />
      </Modal>
    </>
  );
}

describe('a dialog', () => {
  it('begins at its title, so Enter confirms nothing', async () => {
    const confirm = vi.fn();
    draw(<Question confirm={confirm} />);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    const dialog = screen.getByRole('dialog', { name: 'Send it to six people?' });
    // The page behind it is out of use, and nothing says that a bar over it is.
    expect(screen.queryByRole('button', { name: 'Send' })?.closest('[inert]')).not.toBeNull();
    expect(dialog.closest('[inert]')).toBeNull();
    expect(dialog.getAttribute('aria-modal')).toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.textContent).toBe('Send it to six people?');
    await userEvent.keyboard('{Enter}');
    expect(confirm).not.toHaveBeenCalled();
    await expectClean(document.body);
  });

  it('keeps the focus inside, and gives it back when Escape closes it', async () => {
    draw(<Question confirm={() => {}} />);
    const send = screen.getByRole('button', { name: 'Send' });
    await userEvent.click(send);
    const last = screen.getByRole('button', { name: 'Send to six people' });
    last.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(last);
    // The Escape is used up: it does not also clear an agent's marks.
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    await userEvent.keyboard('{Escape}');
    window.removeEventListener('keydown', heard);
    expect(heard).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(send);
  });

  it('closes the one on top alone', async () => {
    draw(<Question confirm={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await userEvent.click(screen.getByRole('button', { name: 'Read it again' }));
    expect(overlaysOpen()).toBe(2);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'The email' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Send it to six people?' })).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(overlaysOpen()).toBe(0);
  });

  it('is closed by a press beside it, unless it asks something strictly', async () => {
    const { again } = draw(<Question confirm={() => {}} />);
    const scrim = () => document.querySelector('[data-scrim]') ?? document.body;
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect([overlaysOpen(), isAsking()]).toEqual([1, false]);
    fireEvent.pointerDown(scrim());
    expect(screen.queryByRole('dialog')).toBeNull();
    again(<Question confirm={() => {}} strict />);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.pointerDown(scrim());
    expect(screen.getByRole('alertdialog')).toBeDefined();
    expect(isAsking()).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(isAsking()).toBe(false);
  });

  it('never covers the bar of an agent', () => {
    draw(
      <OverlayInset top={36}>
        <Modal open onClose={() => {}} title="A dialog" closeLabel="Close" />
      </OverlayInset>,
    );
    const layer = document.querySelector('[data-scrim]')?.parentElement;
    expect(layer?.style.top).toBe('36px');
  });
});

describe('a dialog under the bar of an agent', () => {
  const barred = (more: ReactNode = null) => (
    <>
      <AgentBar
        name="An agent"
        sentence="waits."
        held
        acts={[
          { key: 'show', label: 'Show it now' },
          { key: 'stop', label: 'Stop showing' },
        ]}
      />
      <Question confirm={() => {}} />
      {more}
    </>
  );
  const button = (name: string) => screen.getByRole('button', { name });

  it('goes with Tab from the dialog to the bar and round again, and never to the page', async () => {
    const { container } = draw(barred());
    await userEvent.click(button('Send'));
    const [first, last] = [button('Close'), button('Send to six people')];
    // From the title, back round to the last of the bar.
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(button('Stop showing'));
    await userEvent.tab();
    expect(document.activeElement).toBe(first);
    last.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(button('Show it now'));
    await userEvent.tab();
    expect(document.activeElement).toBe(button('Stop showing'));
    await userEvent.tab();
    expect(document.activeElement).toBe(first);
    button('Show it now').focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(last);
    await expectClean(container);
  });

  it('puts out of use all but the two, and also what comes later', async () => {
    const { again } = draw(barred());
    await userEvent.click(button('Send'));
    expect(button('Show it now').closest('[inert]')).toBeNull();
    expect(button('Send').closest('[inert]')).not.toBeNull();
    again(barred(<Button label="Came later" />));
    await waitFor(() => expect(button('Came later').closest('[inert]')).not.toBeNull());
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('[inert]')).toBeNull();
    expect(document.activeElement).toBe(button('Send'));
  });
});

describe('a menu', () => {
  function Acts({ act }: { act: () => void }) {
    const [open, setOpen] = useState(false);
    const beside = useRef<HostInstance>(null);
    return (
      <>
        <View ref={beside}>
          <Button label="Acts" onPress={() => setOpen(true)} />
        </View>
        <Menu
          open={open}
          onClose={() => setOpen(false)}
          beside={beside}
          label="Acts"
          closeLabel="Close"
          items={[
            { key: 'a', label: 'Open it', onPress: () => {} },
            { key: 'b', label: 'Pause it', disabled: true, reason: 'Needs an admin' },
            { key: 'c', label: 'End it', danger: true, onPress: act },
          ]}
        />
      </>
    );
  }

  it('begins at its first item, goes round with the arrows, and closes when one is chosen', async () => {
    const act = vi.fn();
    draw(<Acts act={act} />);
    await userEvent.click(screen.getByRole('button', { name: 'Acts' }));
    const item = (name: RegExp) => screen.getByRole('menuitem', { name });
    expect(document.activeElement).toBe(item(/Open it/));
    fireEvent.keyDown(item(/Open it/), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item(/End it/));
    fireEvent.keyDown(item(/End it/), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item(/Open it/));
    fireEvent.click(item(/End it/));
    expect(act).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('comes from the bottom of a phone, with a way to close it', async () => {
    draw(<Acts act={() => {}} />, { width: 'phone' });
    await userEvent.click(screen.getByRole('button', { name: 'Acts' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('stands under its button, over it at the end of the window, and always inside', () => {
    const window = { width: 1000, height: 800 };
    const size = { width: 240, height: 300 };
    const button = { x: 400, y: 100, width: 100, height: 32 };
    expect(placeBeside(button, size, window, { side: 'start', turned: false })).toMatchObject({
      x: 400,
      y: 136,
    });
    expect(placeBeside(button, size, window, { side: 'end', turned: false })).toMatchObject({
      x: 260,
      y: 136,
    });
    expect(placeBeside(button, size, window, { side: 'end', turned: true })).toMatchObject({ x: 400 });
    expect(placeBeside({ ...button, y: 700 }, size, window, { side: 'start', turned: false }).y).toBe(396);
    expect(placeBeside({ ...button, x: 980 }, size, window, { side: 'start', turned: false }).x).toBe(752);
    expect(
      placeBeside(button, { width: 240, height: 2000 }, window, { side: 'start', turned: false }).maxHeight,
    ).toBe(656);
  });
});

describe('the bar of an agent', () => {
  it('names the agent, says what it does, and stops it', async () => {
    const stop = vi.fn();
    const { container } = draw(
      <AgentBar
        name="Dana's coding agent"
        sentence="is showing you the draft."
        acts={[
          { key: 'stop', label: 'Stop showing', onPress: stop },
          { key: 'busy', label: 'Clearing', busy: true, onPress: stop },
        ]}
      />,
    );
    expect(screen.getByRole('region', { name: "Dana's coding agent" })).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe("Dana's coding agent is showing you the draft.");
    fireEvent.click(screen.getByRole('button', { name: 'Clearing' }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop showing' }));
    expect(stop).toHaveBeenCalledTimes(1);
    await expectClean(container);
  });

  it('is full of colour while it shows, and plain with a line of that colour while it waits', () => {
    for (const administering of [false, true]) {
      const look = (held: boolean) => {
        const drawn = draw(
          <AgentBar
            name="An agent"
            sentence="is here."
            held={held}
            administering={administering}
            acts={[]}
          />,
        );
        const { backgroundColor, borderBottomWidth, borderBottomColor } = getComputedStyle(
          screen.getByRole('region', { name: 'An agent' }),
        );
        drawn.unmount();
        return { backgroundColor, borderBottomWidth, borderBottomColor };
      };
      const [shows, waits] = [look(false), look(true)];
      expect(waits.backgroundColor).not.toBe(shows.backgroundColor);
      expect(waits.borderBottomWidth).toBe('2px');
      expect(waits.borderBottomColor).toBe(shows.backgroundColor);
    }
  });

  it('gives the ring of focus the colour of its words, for the ring of the page is that of its ground', () => {
    draw(<AgentBar name="An agent" sentence="is here." acts={[]} />);
    const bar = screen.getByRole('region', { name: 'An agent' });
    expect(bar.style.getPropertyValue('--superseo-focus')).toBe(day.onSea);
  });

  it('gives the window back to the dialogs when it goes', () => {
    const height = vi.fn();
    const { unmount } = draw(<AgentBar name="An agent" sentence="is here." acts={[]} onHeight={height} />);
    unmount();
    expect(height).toHaveBeenLastCalledWith(0);
  });
});

const box = { x: 100, y: 100, width: 80, height: 20 };
const marks: readonly ShownMark[] = markShapes.map((shape): ShownMark => {
  const shared = { key: shape, said: `Mark ${shape}`, text: `About ${shape}` };
  if (shape === 'arrow') return { ...shared, shape, from: box, to: { ...box, x: 400 } };
  if (shape === 'step') return { ...shared, shape, box, number: 3 };
  if (shape === 'stroke')
    return {
      ...shared,
      shape,
      points: [
        { x: 1, y: 1 },
        { x: 4, y: 5 },
      ],
    };
  return { ...shared, shape, box };
});

describe('the marks of an agent', () => {
  it('has a round point for a pointer, a ring of the ground round it, and a shadow under its words', () => {
    const { container } = draw(
      <Marks
        marks={[{ key: 'a', shape: 'pointer', box, said: 'Here', text: 'Look' }]}
        width={800}
        height={600}
        label="Marks"
      />,
    );
    const point = container.querySelector('circle');
    expect(point?.getAttribute('fill')).toBe(day.sea);
    expect(point?.getAttribute('stroke')).toBe(day.card);
    const note = screen.getByText('Look').parentElement;
    expect(getComputedStyle(note as Element).boxShadow).toContain('0px 6px 18px');
  });

  it('draws all nine, says each, and leaves the page in use', async () => {
    const { container } = draw(<Marks marks={marks} width={800} height={600} label="Shown by an agent" />);
    expect(marks).toHaveLength(9);
    const said = within(screen.getByRole('list', { name: 'Shown by an agent' })).getAllByRole('listitem');
    expect(said.map((one) => one.textContent)).toEqual(
      markShapes.map((shape) => `Mark ${shape}: About ${shape}`),
    );
    expect(container.querySelectorAll('button, a, [tabindex="0"], input')).toHaveLength(0);
    await expectClean(container);
  });

  it('draws the words of an agent as text and never as markup', () => {
    const text = '<img src=x onerror=alert(1)> [a](https://example.com)';
    const { container } = draw(
      <Marks
        marks={[{ key: 'a', shape: 'note', box, said: 'A note', text }]}
        width={800}
        height={600}
        label="Marks"
      />,
    );
    expect(container.querySelector('img, a')).toBeNull();
    expect(screen.getByText(text)).toBeDefined();
  });

  it('reaches from edge to edge', () => {
    expect(edgeToward(box, { x: 1000, y: 110 })).toEqual({ x: 180, y: 110 });
    expect(edgeToward(box, { x: 140, y: 110 })).toEqual({ x: 140, y: 110 });
    expect(arrowOf(box, { ...box, x: 400 })).toMatchObject({ path: 'M183 110L395 110', length: 212 });
    expect(
      strokeOf([
        { x: 0, y: 0 },
        { x: 3, y: 4 },
        { x: 3, y: 14 },
      ]).length,
    ).toBe(15);
    expect(strokeOf([])).toEqual({ path: '', length: 0 });
    expect(outlineOf(box).path).toContain('Z');
    const round = circleOf({ x: 0, y: 0, width: 100, height: 100 });
    expect(round.length).toBeCloseTo(2 * Math.PI * (50 * Math.SQRT2 + 4), 3);
  });

  it('puts words where they can be read', () => {
    const page = { width: 800, height: 600 };
    expect(noteBeside(box, page)).toEqual({ x: 100, top: 130 });
    expect(noteBeside({ ...box, y: 570 }, page)).toEqual({ x: 100, bottom: 40 });
    expect(noteBeside({ ...box, x: 790 }, page).x).toBe(532);
    expect(noteBeside({ x: 0, y: 0, width: 800, height: 600 }, page)).toEqual({ x: 8, top: 536 });
    // Beside the point of a pointer, on the side with room for them.
    expect(noteAside({ x: 100, y: 100 }, page)).toEqual({ x: 114, top: 84 });
    expect(noteAside({ x: 700, y: 100 }, page)).toEqual({ right: 114, top: 84 });
  });
});

it('is the frame of a phone', async () => {
  const back = vi.fn();
  const { container } = draw(
    <>
      <PhoneHead title="Two things wait" back={{ label: 'Back to today', onPress: back }} />
      <PhoneBody foot={<Button label="Approve" kind="primary" />}>
        <Input label="A note" value="" onChange={() => {}} />
        <Text>Words</Text>
      </PhoneBody>
      <PhoneTabs
        label="Sections"
        current="today"
        items={[
          { key: 'today', label: 'Today', icon: 'calendar', href: '/m' },
          {
            key: 'approvals',
            label: 'Approvals',
            icon: 'approve',
            href: '/m/approvals',
            count: '2',
            countLabel: '2 wait',
          },
        ]}
      />
    </>,
    { width: 'phone' },
  );
  await userEvent.click(screen.getByRole('button', { name: 'Back to today' }));
  expect(back).toHaveBeenCalled();
  const nav = screen.getByRole('navigation', { name: 'Sections' });
  expect(within(nav).getByRole('link', { name: 'Today' }).getAttribute('aria-current')).toBe('page');
  expect(within(nav).getAllByRole('link')[1]?.textContent).toContain('2 wait');
  await expectClean(container);
});
