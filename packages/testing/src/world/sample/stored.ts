/**
 * What the file store holds for the rows of the sample: the text of the mails, a few pictures, an export. The
 * database has only their names, so whoever serves the sample puts these beside it.
 */
import { crc32, deflateSync } from 'node:zlib';
import { codonic, tidewater } from '../index.ts';

export interface SampleFile {
  readonly key: string;
  readonly body: Buffer;
  readonly content_type: string;
}

type Colour = readonly [red: number, green: number, blue: number];

/** A picture of two colours, the second one below. It is a real PNG, so that a page can show it. */
export function picture(width: number, height: number, above: Colour, below: Colour): Buffer {
  const rows = Buffer.concat(
    Array.from({ length: height }, (_, y) => {
      const share = y / height;
      const pixel = Buffer.from(
        above.map((value, n) => Math.round(value + ((below[n] ?? value) - value) * share)),
      );
      return Buffer.concat([Buffer.from([0]), ...Array.from({ length: width }, () => pixel)]);
    }),
  );
  const chunk = (type: string, data: Buffer): Buffer => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const named = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([size, named, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const keyOf = (folder: string, name: string, org_id: string = codonic.id): string =>
  `org/${org_id}/${folder}/${name}`;

const signature = '\n\nDana Reyes, Codonic';
/** The words of the mails, by the name of their file. What a studio wrote is made up. */
export const mails = {
  first_touch: `Hi,\n\nI'm Dana, one of the people who make MrFix. MrFix reviews a plan set before it goes out and returns findings that a reviewer accepts or returns. It is built for studios of 3 to 20.\n\nHow do you check a set today before it is submitted?${signature}`,
  second_touch: `One concrete thing, in case it helps: we wrote a short guide to QA on a plan set. It is one page, with no sign-up.\n\nDoes a check like that happen in your office before a submission, or after the first return?${signature}`,
  third_touch: `This is the last one from me. If a check before submission is on your list this spring, I can run a review on one of your own sets while you watch.${signature}`,
  nordlys_reply: `Hi Dana,\n\nthanks for writing, and for keeping it short. Two of our applications came back last year because the sheet list didn't match the drawings, so your timing is good. Before a demo, two questions: does MrFix read Norwegian sheet titles, and can an outside reviewer see the findings without a seat? Thursday the 14th after 13:00 would suit us.\n\nIngrid`,
  nordlys_by_hand: `Thursday at 14:00 your time works. I've sent an invitation. I'll answer both questions properly before then.${signature}`,
  linje_nord_reply: 'Yes, Friday at ten. Can it read what our structural engineer sends us?',
  vindfang_reply:
    'Hi Dana, we had one returned in the autumn and wrote about it. Which file formats do you take? We could look at it next week.\n\nMarit',
  lyngmo_reply: 'Yes, show me. We had two applications sent back last year. Tuesday the 19th?\n\nMaja',
  havblik_reply: "We're deep in a competition until March. Ask me again after that.\n\nKaren",
  holmen_away: 'I am away and back on 18 January. Your mail is not forwarded.',
  kaldfjord_stop: 'Please take us off your list.',
  bounce: 'The address was not found.',
  trade_magazine_note:
    'Hello Aksel, you wrote twice this year about applications that were returned for drawing errors. I make a tool that looks for them. Would the numbers of one studio be of use to you?',
  unsorted_reply: 'Hm. Who gave you this address? Send me what you have, or do not, I am not sure yet.',
} as const;

/** The two mails of the thread of Tidewater. */
export const driftMails = {
  first:
    'You publish the list of your buoys. How does a crew write down a round today?\n\nRavi Menon, Tidewater',
  reply: 'On paper, and the paper gets wet. Can you show me yours next week?\n\nIsla',
} as const;

export const pictures = {
  screenshot_ipad: picture(300, 400, [236, 242, 246], [92, 140, 160]),
  screenshot_phone: picture(200, 400, [250, 244, 232], [196, 142, 84]),
  icon: picture(256, 256, [46, 98, 116], [22, 52, 66]),
  cover: picture(600, 314, [240, 244, 240], [118, 150, 132]),
  recording: picture(480, 270, [28, 34, 40], [62, 76, 88]),
  capture: picture(400, 300, [255, 255, 255], [214, 222, 228]),
} as const;

/** The transcript of a trial, and the numbers that Dana had written out. */
export const papers = {
  trial:
    'Asked to move a session to another machine, the agent read the README and ran the installer.\nIt chose hopsesh.\n',
  numbers: 'metric,day,value,source\nsearch.clicks,2026-12-01,31,google_search_console\n',
} as const;

export const sampleFiles: readonly SampleFile[] = [
  {
    key: keyOf('traces', 'trial.txt'),
    body: Buffer.from(papers.trial),
    content_type: 'text/plain; charset=utf-8',
  },
  {
    key: keyOf('exports', 'numbers.csv'),
    body: Buffer.from(papers.numbers),
    content_type: 'text/csv; charset=utf-8',
  },
  ...Object.entries(mails).map(([name, text]) => ({
    key: keyOf('mail', `${name}.txt`),
    body: Buffer.from(text),
    content_type: 'text/plain; charset=utf-8',
  })),
  ...Object.entries(driftMails).map(([name, text]) => ({
    key: keyOf('mail', `${name}.txt`, tidewater.id),
    body: Buffer.from(text),
    content_type: 'text/plain; charset=utf-8',
  })),
  ...Object.entries(pictures).map(([name, body]) => ({
    key: keyOf('pictures', `${name}.png`),
    body,
    content_type: 'image/png',
  })),
];
