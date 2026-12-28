/**
 * How wide a text is, without drawing it. SVG text neither wraps nor cuts itself off, on the web or on a phone,
 * so a drawing works out its lines before it is drawn. The widths are those of the four bundled faces, in
 * hundredths of the text's size.
 */

export type Face = 'text' | 'mono' | 'title' | 'voice';

const read = (widths: string) => widths.split(' ').map(Number);

/** From the space to the tilde, in the order of ASCII. */
const table = {
  text: read(
    '24 28 42 71 60 93 69 24 33 33 45 60 27 40 27 38 60 60 60 60 60 60 60 60 60 60 29 29 60 60 60 48 89 64 65 62 67 58 56 69 71 40 51 63 50 81 71 71 61 71 64 58 57 68 61 89 61 59 58 32 38 32 60 56 60 53 58 50 58 55 32 53 57 25 25 53 27 87 57 56 58 58 37 49 35 57 49 77 51 50 46 34 31 34 60',
  ),
  strong: read(
    '24 31 47 66 60 96 71 26 34 34 56 60 30 40 30 44 60 60 60 60 60 60 60 60 60 60 32 32 60 60 60 49 90 67 66 64 69 60 58 71 72 42 54 68 52 82 72 71 64 71 66 61 58 69 64 95 65 63 60 33 44 33 60 56 60 56 60 51 60 56 35 54 59 27 27 56 29 89 59 56 60 60 39 50 37 59 52 82 54 52 50 36 38 36 60',
  ),
  voice: read(
    '23 26 34 55 55 79 67 18 26 26 43 50 22 33 22 40 55 55 55 55 55 55 55 55 55 55 25 26 50 50 50 42 90 66 61 67 73 60 55 71 75 32 40 67 55 92 72 74 57 74 61 52 61 72 64 89 65 63 60 31 37 31 50 39 50 46 44 35 47 37 29 40 47 27 24 45 24 72 51 42 48 43 37 32 30 48 44 62 46 45 39 30 24 30 50',
  ),
  title: read(
    '21 24 30 59 57 92 68 16 28 28 41 49 16 30 20 34 59 28 54 56 58 56 59 48 60 59 20 20 49 49 49 40 90 63 59 63 62 53 51 65 63 22 31 60 45 80 67 66 57 66 60 58 51 62 61 90 59 57 54 28 33 28 52 57 28 52 56 53 56 53 35 55 54 21 22 52 21 84 54 56 56 56 37 50 35 54 52 78 51 53 46 32 20 33 49',
  ),
};
const narrow: Readonly<Record<string, number>> = {
  '·': 33,
  '–': 59,
  '…': 87,
  '’': 27,
  '‘': 27,
  '\u00a0': 24,
};

/** Isolates and marks of direction take no room. */
const noRoom = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069]/;
/** Han, kana and hangul are as wide as they are tall. */
const square = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7ff\uf900-\ufaff\uff00-\uff60]/;

function widthOf(letter: string, face: Face, strong: boolean): number {
  if (noRoom.test(letter)) return 0;
  if (square.test(letter)) return 100;
  if (face === 'mono') return 60;
  const widths = face === 'text' && strong ? table.strong : table[face];
  // A letter outside ASCII, such as é or ש, is taken to be a wide one: a label is cut early, never late.
  return widths[letter.charCodeAt(0) - 32] ?? narrow[letter] ?? 68;
}

export interface TextStyle {
  size: number;
  face?: Face | undefined;
  strong?: boolean | undefined;
  /** Letter spacing in pixels. */
  spacing?: number | undefined;
}

export function textWidth(
  text: string,
  { size, face = 'text', strong = false, spacing = 0 }: TextStyle,
): number {
  let hundredths = 0;
  let letters = 0;
  for (const letter of text) {
    hundredths += widthOf(letter, face, strong);
    letters += 1;
  }
  return (hundredths * size) / 100 + letters * spacing;
}

/** The text, or as much of it as fits with an ellipsis. */
export function fitText(text: string, room: number, style: TextStyle): string {
  if (textWidth(text, style) <= room) return text;
  const letters = [...text];
  while (letters.length > 0 && textWidth(`${letters.join('').trimEnd()}…`, style) > room) letters.pop();
  return letters.length === 0 ? '' : `${letters.join('').trimEnd()}…`;
}

/** The text in lines that fit. The last line that is allowed ends in an ellipsis when there is more. */
export function wrapText(
  text: string,
  room: number,
  style: TextStyle,
  most = Number.POSITIVE_INFINITY,
): string[] {
  const lines: string[] = [];
  let line = '';
  const words = text.split(/\s+/).filter((word) => word !== '');
  for (const [index, word] of words.entries()) {
    const longer = line === '' ? word : `${line} ${word}`;
    if (line === '' || textWidth(longer, style) <= room) {
      line = longer;
      continue;
    }
    if (lines.length + 1 >= most)
      return [...lines, fitText([line, ...words.slice(index)].join(' '), room, style)];
    lines.push(line);
    line = word;
  }
  if (line !== '') lines.push(line);
  return lines.map((each) => fitText(each, room, style));
}
