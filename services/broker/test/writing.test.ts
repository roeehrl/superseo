/** A released write, on real forms: to the character, once, and nothing that was not released. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Answer, createSite, type Site } from './site.ts';
import { createSessionWorld, type SessionWorld } from './world.ts';

const form = `
<title>Submit a tool</title><h1>Submit a tool</h1>
<form action="/submit" method="post" enctype="multipart/form-data">
  <p><label for="n">Name *</label> <input id="n" name="name" required maxlength="40"></p>
  <p><label>Description <textarea name="about"></textarea></label></p>
  <p><label>Category <select name="cat"><option value="">Choose</option><option value="7">Gardening &amp; plants</option></select></label></p>
  <fieldset><legend>Price</legend><label><input type="radio" name="price" value="f">Free</label><label><input type="radio" name="price" value="p">Paid</label></fieldset>
  <p><label><input type="checkbox" name="terms" value="1"> I agree to the rules</label></p>
  <p><label>Launched on <input type="date" name="on"></label></p>
  <p><label>Logo <input type="file" name="logo"></label></p>
  <p><label>Extra <input name="extra"></label></p>
  <button>Submit the tool</button>
</form>`;
const values = [
  { name: 'Name', value: 'Figs & more "quoted"' },
  { name: 'Description', value: 'Two lines,\nand an emoji: 🌳 — done.' },
  { name: 'Category', value: 'Gardening & plants' },
  { name: 'Price', value: 'Free' },
  { name: 'I agree to the rules', value: 'true' },
  { name: 'Launched on', value: '2027-01-10' },
];
const at = 'https://dir.example/new';
let site: Site;
let world: SessionWorld;
beforeAll(async () => {
  site = await createSite(({ path }): Answer | string | null => {
    if (path === '/new') return form;
    if (path === '/submit') return { status: 303, headers: { location: '/tools/figs' } };
    if (path === '/tools/figs') return '<h1>Thank you</h1><p>It stands here now.</p>';
    if (path === '/nothing')
      return '<h1>Dead</h1><label>Name <input name="name"></label><button type="button">Submit the tool</button>';
    if (path === '/away')
      return '<h1>Away</h1><form action="https://elsewhere.example/take" method="post"><label>Name <input name="name"></label><button>Submit the tool</button></form>';
    if (path === '/refuses')
      return '<h1>Submit</h1><form action="/refuses" method="post"><p class="error">This name is taken</p><label>Name <input name="name"></label><button>Submit the tool</button></form>';
    if (path === '/shouts')
      return '<h1>Submit</h1><label>Name <input name="name" oninput="this.value=this.value.toUpperCase()"></label><button>Submit the tool</button>';
    if (path === '/two')
      return '<h1>Two</h1><button>Submit the tool</button><button>Submit the tool</button>';
    if (path === '/code')
      return `<h1>Submit</h1><p>${'Long text of a page. '.repeat(300)}</p><label>Name <input name="name"></label><label>Verification code <input name="otp"></label><button>Submit the tool</button>`;
    if (path === '/rich')
      return '<h1>Write</h1><div contenteditable="true" aria-label="Your post" style="min-height:40px"></div><button onclick="document.body.innerHTML=\'<h1>Posted</h1><p id=o></p>\';document.getElementById(\'o\').textContent=window.t">Post</button><script>document.querySelector("[contenteditable]").addEventListener("input",e=>window.t=e.target.innerText)</script>';
    return null;
  });
  world = await createSessionWorld(site, {
    open: {
      allow_list: ['dir.example'],
      start_at: 'https://dir.example/new',
      limits: { actions_most: 60, working_ms: 9e5, no_progress_ms: 1.8e5 },
    },
  });
  await world.isUp();
});
beforeEach(() => {
  site.asked.length = 0;
});
afterAll(async () => {
  await world?.end();
  await site?.close();
});
const posts = (path = '/submit') => site.askedFor(path).filter(({ method }) => method === 'POST');

describe('a write', () => {
  it('fills every kind of field, presses the control, and says where it stands', async () => {
    const logo = Buffer.from('GIF89a the logo');
    world.files.set('https://files.example/logo', logo);
    const done = await world.act({
      once: 'one',
      address: at,
      fields: values,
      files: [
        {
          field: 'Logo',
          name: 'logo.gif',
          content_type: 'image/gif',
          size_bytes: logo.length,
          link: 'https://files.example/logo',
        },
      ],
      control: 'Submit the tool',
    });
    expect(done).toMatchObject({ outcome: 'done', url: 'https://dir.example/tools/figs' });
    expect(posts()).toHaveLength(1);
    const body = Buffer.from(posts()[0]?.body ?? '', 'latin1').toString('utf8');
    for (const text of [
      'Figs & more "quoted"',
      'Two lines,\r\nand an emoji: 🌳 — done.',
      '\r\n\r\n7\r\n',
      '\r\n\r\nf\r\n',
      '2027-01-10',
      'GIF89a the logo',
      'logo.gif',
    ]) {
      expect(body).toContain(text);
    }
    // Its line was there before the press, and learned its end afterwards.
    const lines = world.platform
      .of('step')
      .filter(({ line }) => line.once === 'one')
      .map(({ line }) => line);
    expect(lines.map(({ n, outcome }) => [n, outcome])).toEqual([
      [lines[0]?.n, 'failed'],
      [lines[0]?.n, 'done'],
    ]);
    expect(lines[0]).toMatchObject({ what: 'press', element: 'Submit the tool' });

    // The same key again presses nothing and gives the same answer.
    expect(await world.act({ once: 'one', address: at, fields: values, control: 'Submit the tool' })).toEqual(
      done,
    );
    expect(posts()).toHaveLength(1);
  });

  it('writes a rich text to the character', async () => {
    const done = await world.act({
      address: 'https://dir.example/rich',
      fields: [{ name: 'Your post', value: 'Hello figs, “dear” friends' }],
      control: 'Post',
    });
    expect(done.outcome).toBe('done');
    expect((await world.read({ kind: 'look' })).tree).toContain('Hello figs, “dear” friends');
  });
});

describe('what was not released is a person’s to decide', () => {
  const cases: [string, Parameters<SessionWorld['act']>[0], RegExp][] = [
    [
      'a field that the page has not',
      { address: at, fields: [{ name: 'Phone', value: '1' }], control: 'Submit the tool' },
      /no field "Phone"/,
    ],
    [
      'a control that the page has not',
      { address: at, fields: [values[0] as never], control: 'Publish' },
      /no control "Publish"/,
    ],
    [
      'two controls of one name',
      { address: 'https://dir.example/two', control: 'Submit the tool' },
      /more than one control/,
    ],
    [
      'a required field that was not released',
      { address: at, fields: [values[1] as never], control: 'Submit the tool' },
      /wants another field/,
    ],
    [
      'a value that is too long',
      { address: at, fields: [{ name: 'Name', value: 'x'.repeat(41) }], control: 'Submit the tool' },
      /40 characters/,
    ],
    [
      'a field that changes the text',
      {
        address: 'https://dir.example/shouts',
        fields: [{ name: 'Name', value: 'quiet' }],
        control: 'Submit the tool',
      },
      /to the character/,
    ],
    [
      'a field for a code',
      {
        address: 'https://dir.example/code',
        fields: [{ name: 'Verification code', value: '1' }],
        control: 'Submit the tool',
      },
      /code/,
    ],
    [
      'a page after which nothing happens',
      {
        address: 'https://dir.example/nothing',
        fields: [{ name: 'Name', value: 'x' }],
        control: 'Submit the tool',
      },
      /Nothing changed/,
    ],
    [
      'a form that the site refuses',
      {
        address: 'https://dir.example/refuses',
        fields: [{ name: 'Name', value: 'x' }],
        control: 'Submit the tool',
      },
      /did not take it|Nothing changed/,
    ],
    [
      'a form that sends elsewhere',
      {
        address: 'https://dir.example/away',
        fields: [{ name: 'Name', value: 'x' }],
        control: 'Submit the tool',
      },
      /not on the list/,
    ],
  ];
  it.each(cases)('%s', async (_name, act, says) => {
    const answer = await world.act(act);
    expect(answer).toMatchObject({ outcome: 'hand_off', origin: 'https://dir.example' });
    expect(answer).toHaveProperty('detail', expect.stringMatching(says));
    expect(posts()).toEqual([]);
    expect(site.asked.filter(({ host }) => host === 'elsewhere.example')).toEqual([]);
  });

  it('writes nothing where the rule of the place allows none, and no file that is not the released one', async () => {
    const rules = { hosts: ['dir.example'], platform_hosts: [], may_write: false };
    expect(await world.act({ address: at, fields: values, control: 'Submit the tool', rules })).toMatchObject(
      {
        outcome: 'hand_off',
        reason: 'outside_payload',
      },
    );
    world.files.set('https://files.example/other', Buffer.from('longer than it should be'));
    const file = {
      field: 'Logo',
      name: '../../etc/x',
      content_type: 'image/gif',
      size_bytes: 3,
      link: 'https://files.example/other',
    };
    expect(
      await world.act({ address: at, fields: values, files: [file], control: 'Submit the tool' }),
    ).toMatchObject({
      detail: expect.stringContaining('not the released one'),
    });
    expect(posts()).toEqual([]);
  });

  it('stops reading a file at the first byte that was not released', async () => {
    let pieces = 0;
    const link = 'https://files.example/endless';
    world.platform.links.set(
      link,
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              pieces += 1;
              controller.enqueue(new Uint8Array(64 * 1024));
            },
          }),
        ),
    );
    const file = { field: 'Logo', name: 'logo.gif', content_type: 'image/gif', size_bytes: 100_000, link };
    const answer = await world.act({
      address: at,
      fields: values,
      files: [file],
      control: 'Submit the tool',
    });
    expect(answer).toMatchObject({ detail: expect.stringContaining('not the released one') });
    expect(pieces).toBeLessThan(20);
    expect(posts()).toEqual([]);
  });

  it('may be done with the same key when nothing was pressed the first time', async () => {
    const act = { once: 'later', address: at, control: 'Submit the tool' };
    expect(await world.act({ ...act, fields: [values[1] as never] })).toMatchObject({ outcome: 'hand_off' });
    expect(await world.act({ ...act, fields: values })).toMatchObject({ outcome: 'done' });
    expect(posts()).toHaveLength(1);
  });

  it('is refused while a person has the keyboard, and on a page outside the list', async () => {
    await world.session.changeHands('person');
    await expect(
      world.act({ address: at, fields: values, control: 'Submit the tool' }),
    ).rejects.toMatchObject({ fault: { code: 'state' } });
    await world.session.changeHands('agent');
    await expect(
      world.act({ address: 'https://elsewhere.example/', control: 'Submit the tool' }),
    ).rejects.toMatchObject({ fault: { code: 'blocked' } });
    expect(posts()).toEqual([]);
  });
});
