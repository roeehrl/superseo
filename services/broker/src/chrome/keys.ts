/** The keys of a keyboard with the American layout, as the debugging channel wants them pressed. */

export interface Key {
  readonly key: string;
  readonly code: string;
  readonly windowsVirtualKeyCode: number;
  /** What it writes. Left out: it writes nothing. */
  readonly text?: string;
  /** It is written with shift held. */
  readonly shift?: boolean;
}

const named: Readonly<Record<string, Key>> = Object.fromEntries(
  (
    [
      ['Backspace', 8],
      ['Tab', 9],
      ['Enter', 13, '\r'],
      ['Shift', 16, undefined, 'ShiftLeft'],
      ['Control', 17, undefined, 'ControlLeft'],
      ['Alt', 18, undefined, 'AltLeft'],
      ['CapsLock', 20],
      ['Escape', 27],
      ['PageUp', 33],
      ['PageDown', 34],
      ['End', 35],
      ['Home', 36],
      ['ArrowLeft', 37],
      ['ArrowUp', 38],
      ['ArrowRight', 39],
      ['ArrowDown', 40],
      ['Insert', 45],
      ['Delete', 46],
    ] as const
  ).map(([key, number, text, code]) => [
    key,
    { key, code: code ?? key, windowsVirtualKeyCode: number, ...(text === undefined ? {} : { text }) },
  ]),
);

const signs: readonly (readonly [string, string, string, number])[] = [
  ['`', '~', 'Backquote', 192],
  ['1', '!', 'Digit1', 49],
  ['2', '@', 'Digit2', 50],
  ['3', '#', 'Digit3', 51],
  ['4', '$', 'Digit4', 52],
  ['5', '%', 'Digit5', 53],
  ['6', '^', 'Digit6', 54],
  ['7', '&', 'Digit7', 55],
  ['8', '*', 'Digit8', 56],
  ['9', '(', 'Digit9', 57],
  ['0', ')', 'Digit0', 48],
  ['-', '_', 'Minus', 189],
  ['=', '+', 'Equal', 187],
  ['[', '{', 'BracketLeft', 219],
  [']', '}', 'BracketRight', 221],
  ['\\', '|', 'Backslash', 220],
  [';', ':', 'Semicolon', 186],
  ["'", '"', 'Quote', 222],
  [',', '<', 'Comma', 188],
  ['.', '>', 'Period', 190],
  ['/', '?', 'Slash', 191],
  [' ', ' ', 'Space', 32],
];

const written = new Map<string, Key>();
for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
  const upper = letter.toUpperCase();
  const same = { code: `Key${upper}`, windowsVirtualKeyCode: upper.charCodeAt(0) };
  written.set(letter, { ...same, key: letter, text: letter });
  written.set(upper, { ...same, key: upper, text: upper, shift: true });
}
for (const [plain, shifted, code, windowsVirtualKeyCode] of signs) {
  written.set(shifted, { key: shifted, code, windowsVirtualKeyCode, text: shifted, shift: true });
  written.set(plain, { key: plain, code, windowsVirtualKeyCode, text: plain });
}

/** The key with this name of the browser standard, or that writes this character. Null: no key has it. */
export const keyOf = (name: string): Key | null =>
  (Object.hasOwn(named, name) ? named[name] : written.get(name)) ?? null;
