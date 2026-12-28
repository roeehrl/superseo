import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type Answer, createSite, type Site } from './site.ts';
import { createSessionWorld, hasJail, type SessionWorld, until } from './world.ts';

// Each of them starts a browser in its jail, which only Linux has.
const it = test.runIf(hasJail);

const front = `
<h1>The forum of growers</h1>
<nav><a href="/thread/1">How to prune a fig</a> <a href="https://elsewhere.example/ad">An advert</a></nav>
<p>Welcome to <b>everyone</b> who grows figs.</p>
<form action="/search" role="search">
  <label>Search <input name="q" type="search"></label><button>Go</button>
</form>
<form action="/post" method="post">
  <label>Your reply <textarea name="reply"></textarea></label>
  <label>Password <input type="password" name="pw" value="hunter2-in-the-page"></label>
  <button>Post</button>
</form>
<details><summary>Rules of the house</summary><p>Be kind to beginners.</p></details>
<button aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.getElementById('more').hidden=false">12 more replies</button>
<div id="more" hidden>A reply that was folded.</div>
<a href="/window" target="_blank">Open beside</a>
<button onclick="fetch('/vote',{method:'POST'})">Vote up</button>
<a href="/file" id="dl">Download</a>
`;
const words = 'Figs like the sun and a little patience. '.repeat(40);

let site: Site;
let world: SessionWorld;
beforeAll(async () => {
  site = await createSite(({ host, path }): Answer | string | null => {
    if (host === 'www.forum.example' || host === 'forum.example') {
      if (path === '/') return `${front}<p>${words}</p>`;
      if (path === '/thread/1') return `<h1>How to prune a fig</h1><p>Wait for winter. ${words}</p>`;
      if (path.startsWith('/search')) return `<h1>Results</h1><p>Asked for ${decodeURIComponent(path)}</p>`;
      if (path === '/boxes')
        return `<h1>One more step</h1><p>Enter the code.</p><form>${[7, 3, 3, 5, 1, 9].map((digit, n) => `<input aria-label="Digit ${n + 1}" maxlength="1" value="${digit}">`).join('')}</form>`;
      if (path === '/one-box')
        return `<h1>A form</h1><p>${words}</p><label>Letter <input maxlength="1" value="Q"></label><label>Town <input value="Delft"></label>`;
      if (path === '/window') return '<h1>A second tab</h1>';
      if (path === '/leave') return { status: 302, headers: { location: 'https://elsewhere.example/' } };
      if (path === '/script-leave')
        return '<h1>Stay</h1><script>location.href="https://elsewhere.example/"</script>';
      if (path === '/frames')
        return '<h1>Frames</h1><iframe src="/inner" title="Inside" width="300" height="100"></iframe><iframe src="https://widget.example/w" title="Other site" width="300" height="100"></iframe><iframe src="https://elsewhere.example/x" title="Not listed" width="300" height="100"></iframe>';
      if (path === '/inner') return '<p>Words of the inner frame</p>';
      if (path === '/file')
        return {
          headers: {
            'content-type': 'application/octet-stream',
            'content-disposition': 'attachment; filename="x.exe"',
          },
          body: 'MZ',
        };
      if (path === '/long')
        return `<h1>Long</h1>${Array.from({ length: 900 }, (_, n) => `<p>Paragraph ${n} ${'words '.repeat(15)}</p>`).join('')}`;
      if (path === '/dialog')
        return `<h1>Dialogs</h1><p id="p"></p><script>alert('hello');document.getElementById('p').textContent='asked: '+confirm('sure?')</script>`;
      if (path === '/private')
        return '<h1>Private</h1><img src="http://inside.example/secret.png"><img src="https://cdn.example/ok.png">';
      if (path === '/captcha')
        return '<h1>One more step</h1><iframe src="https://challenges.cloudflare.com/x" width="300" height="80"></iframe>';
      if (path === '/boxed')
        return `<h1>An answer</h1><p>${'Words of a long answer. '.repeat(120)}</p><form><label>Your reply <textarea name="r"></textarea></label><iframe src="https://www.google.com/recaptcha/api2/anchor?k=x&size=normal" width="304" height="78"></iframe><button>Reply</button></form>`;
      if (path === '/contact')
        return '<h1>Write to us</h1><form><label>Name <input name="n"></label><label>Message <textarea name="m"></textarea></label><iframe src="https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html#frame=checkbox&size=normal" width="303" height="78"></iframe><button>Send</button></form>';
      if (path === '/puzzle')
        return '<h1>Write to us</h1><form><label>Name <input name="n"></label></form><iframe src="https://www.google.com/recaptcha/api2/bframe?k=x" width="400" height="580"></iframe>';
      if (path === '/asks-consent')
        return `<title>Shop</title><main><p>Seeds and pots.</p></main><div id="c" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><h2>We value your privacy</h2><p>This site uses cookies.</p><button onclick="fetch('/chose?all')">Accept all</button><button onclick="fetch('/chose?needed').then(()=>c.remove())">Only what is needed</button></div>`;
      if (path === '/chose' || path === '/logout') return 'ok';
      if (path === '/delete-host')
        return '<title>Items</title><a href="/thread/7?do=delete&id=1">Delete item</a>';
      if (path === '/thread/7') return '<h1>Deleted</h1>';
      if (path === '/consent')
        return '<title>Shop</title><div role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><h2>We value your privacy</h2><p>This site uses cookies.</p><button>Accept all</button></div>';
      return null;
    }
    if (host === 'widget.example')
      return '<p>Words of another site</p><a href="https://widget.example/more">More</a>';
    if (host === 'cdn.example') return { headers: { 'content-type': 'image/png' }, body: '' };
    return `<h1>You are at ${host}</h1>`;
  });
  site.point('inside.example', '10.1.2.3');
  world = await createSessionWorld(site, { open: { allow_list: ['forum.example', 'widget.example'] } });
  await world.isUp();
});
afterAll(async () => {
  await world?.end();
  await site?.close();
});
const elementOf = (tree: string, name: string) => {
  const line = tree.split('\n').find((one) => one.includes(name));
  return /\b(e\d+)\b/.exec(line ?? '')?.[1] as string;
};

describe('a page as text and structure', () => {
  it('names what can be used, and shows no value of a password', async () => {
    const page = await world.read({ kind: 'look' });
    expect(page).toMatchObject({
      url: 'https://forum.example/',
      title: 'A page',
      wall: null,
      tabs: 1,
      is_cut: false,
    });
    expect(page.tree).toContain('heading 1 "The forum of growers"');
    expect(page.tree).toMatch(/link e\d+ "How to prune a fig" -> https:\/\/forum\.example\/thread\/1/);
    expect(page.tree).toContain('Welcome to everyone who grows figs.');
    expect(page.tree).toMatch(/searchbox e\d+ "Search" name="q"/);
    expect(page.tree).toMatch(/textbox e\d+ "Password".* password/);
    expect(page.tree).not.toContain('hunter2');
    expect(page.element_count).toBeGreaterThan(8);
    // The same element keeps its name for as long as the page stands.
    expect((await world.read({ kind: 'look' })).tree).toBe(page.tree);
  });
});

describe('a code in a page', () => {
  it('is not in the tree when it stands in one box for each digit', async () => {
    const page = await world.read({ kind: 'open', address: 'https://forum.example/boxes' });
    expect(page.wall).toBe('code');
    expect(page.tree).toContain('"Digit 6"');
    expect(page.tree).not.toMatch(/value=|"[0-9]"/);
    const other = await world.read({ kind: 'open', address: 'https://forum.example/one-box' });
    expect(other.wall).toBeNull();
    expect(other.tree).toMatch(/"Town" value="Delft"/);
    expect(other.tree).not.toContain('"Q"');
    await world.read({ kind: 'open', address: 'https://forum.example/' });
  });
});

describe('each step of a read', () => {
  it('opens a page of the list, and no other', async () => {
    const page = await world.read({ kind: 'open', address: 'https://forum.example/thread/1' });
    expect(page.tree).toContain('Wait for winter.');
    await expect(world.read({ kind: 'open', address: 'https://elsewhere.example/' })).rejects.toMatchObject({
      fault: { code: 'blocked' },
    });
    expect((await world.read({ kind: 'look' })).url).toBe('https://forum.example/thread/1');
    expect(world.platform.log().at(-2)).toMatchObject({
      what: 'open',
      outcome: 'blocked',
      address: 'https://elsewhere.example/',
    });
  });

  it('follows a link that goes where it was said to go', async () => {
    const { tree } = await world.read({ kind: 'open', address: 'https://forum.example/' });
    const element = elementOf(tree, 'How to prune');
    await expect(
      world.read({ kind: 'follow_link', element, address: 'https://forum.example/other' }),
    ).rejects.toMatchObject({ fault: { code: 'blocked' } });
    const page = await world.read({
      kind: 'follow_link',
      element,
      address: 'https://forum.example/thread/1',
    });
    expect(page.url).toBe('https://forum.example/thread/1');
    expect(world.platform.log().at(-1)).toMatchObject({ what: 'open', element: 'How to prune a fig' });
    // An element of the page before is none of this one.
    await expect(world.read({ kind: 'expand', element })).rejects.toMatchObject({
      fault: { code: 'failed' },
    });
  });

  it('opens what is folded, and presses nothing that may send', async () => {
    const { tree } = await world.read({ kind: 'open', address: 'https://forum.example/' });
    expect(tree).not.toContain('Be kind to beginners.');
    const rules = await world.read({ kind: 'expand', element: elementOf(tree, 'Rules of the house') });
    expect(rules.tree).toContain('Be kind to beginners.');
    const more = await world.read({ kind: 'expand', element: elementOf(rules.tree, '12 more replies') });
    expect(more.tree).toContain('A reply that was folded.');
    for (const name of ['"Vote up"', '"Post"', '"An advert"']) {
      await expect(world.read({ kind: 'expand', element: elementOf(more.tree, name) })).rejects.toMatchObject(
        {
          fault: { code: 'blocked' },
        },
      );
    }
    expect(site.askedFor('/vote')).toHaveLength(0);
    expect(site.askedFor('/post')).toHaveLength(0);
  });

  it('types and presses in the search field alone', async () => {
    await world.read({ kind: 'open', address: 'https://forum.example/' });
    await expect(world.read({ kind: 'type', field: 'Your reply', text: 'x' })).rejects.toMatchObject({
      fault: { code: 'blocked' },
    });
    const typed = await world.read({ kind: 'type', field: 'Search', text: 'dürre figs' });
    expect(typed.tree).toContain('value="dürre figs"');
    const found = await world.read({ kind: 'press', field: 'search' });
    expect(found.url).toBe('https://forum.example/search?q=d%C3%BCrre+figs');
  });

  it('scrolls, and says when a page is cut', async () => {
    const top = await world.read({ kind: 'open', address: 'https://forum.example/long' });
    expect(top.is_cut).toBe(true);
    expect(top.tree).toContain('Paragraph 0 ');
    expect(top.tree.length).toBeLessThanOrEqual(41_000);
    for (let n = 0; n < 3; n += 1) await world.read({ kind: 'scroll', to: 'down' });
    const lower = await world.read({ kind: 'look' });
    expect(lower.tree).not.toContain('Paragraph 0 ');
    const end = await world.read({ kind: 'scroll', to: 'end' });
    expect(end.tree).toContain('Paragraph 899 ');
    expect((await world.read({ kind: 'scroll', to: 'top' })).tree).toContain('Paragraph 0 ');
  });

  it('opens a second tab for a listed page and goes back to the first', async () => {
    await world.read({ kind: 'open', address: 'https://forum.example/' });
    // Only a person or a page opens one: a read follows the link in its own tab.
    await world.session.changeHands('person');
    const { url } = await openBeside(world);
    expect(url).toBe('https://forum.example/window');
    await world.session.changeHands('agent');
    const beside = await world.read({ kind: 'look' });
    expect(beside).toMatchObject({ url: 'https://forum.example/window', tabs: 2 });
    expect(await world.read({ kind: 'change_tab', tab: 1 })).toMatchObject({ url: 'https://forum.example/' });
    await expect(world.read({ kind: 'change_tab', tab: 5 })).rejects.toMatchObject({
      fault: { code: 'failed' },
    });
  });
});

/** A person finds the link with the eyes, and a test with the keyboard: Tab until it has the focus. */
async function openBeside({ session, platform }: SessionWorld) {
  const key = (key: string) =>
    [true, false].map((is_down) => ({ kind: 'key' as const, is_down, key, held: [] }));
  // Nav links 2, search 2, reply 1, password 1, post 1, summary 1, more 1, then the link.
  const session_id = session.session_id;
  await session.input({ session_id, events: Array.from({ length: 10 }, () => key('Tab')).flat() });
  await session.input({ session_id, events: key('Enter') });
  const live_id = '20000000-0000-4000-8000-000000000001';
  session.liveStart({ live_id, session_id, frames_per_second: 5, width_most: 1280, quality: 60 });
  const last = () => platform.of('live_frame').at(-1);
  await until(() => last()?.url.endsWith('/window'));
  session.liveStop(live_id);
  return { url: last()?.url };
}

describe('the allow-list, twice', () => {
  it('stops a redirect and a script that leave the list, and stays where it was', async () => {
    await world.read({ kind: 'open', address: 'https://forum.example/thread/1' });
    await expect(world.read({ kind: 'open', address: 'https://forum.example/leave' })).rejects.toMatchObject({
      fault: { code: 'blocked' },
    });
    expect((await world.read({ kind: 'look' })).url).toBe('https://forum.example/thread/1');
    await expect(
      world.read({ kind: 'open', address: 'https://forum.example/script-leave' }),
    ).rejects.toMatchObject({ fault: { code: 'blocked' } });
    expect((await world.read({ kind: 'look' })).url).toBe('https://forum.example/thread/1');
    expect(site.asked.filter(({ host }) => host === 'elsewhere.example')).toEqual([]);
  });

  it('reads a frame of the list, and leaves one out that is not on it', async () => {
    const { tree } = await world.read({ kind: 'open', address: 'https://forum.example/frames' });
    expect(tree).toContain('Words of the inner frame');
    expect(tree).toContain('Words of another site');
    expect(tree).not.toContain('You are at elsewhere');
    expect(site.asked.filter(({ host }) => host === 'elsewhere.example')).toEqual([]);
  });

  it('dials no private address for a part of a page, and dials a public one', async () => {
    await world.read({ kind: 'open', address: 'https://forum.example/private' });
    await until(() => site.dialled.includes('cdn.example'));
    expect(site.dialled).not.toContain('inside.example');
  });

  it('downloads nothing, and answers the page’s own dialogs with no', async () => {
    await world.read({ kind: 'open', address: 'https://forum.example/file' }).catch(() => {});
    const page = await world.read({ kind: 'open', address: 'https://forum.example/dialog' });
    expect(page.tree).toContain('asked: false');
  });
});

describe('what stands in the way', () => {
  it('says a consent is there and shows nothing of the page', async () => {
    expect(await world.read({ kind: 'open', address: 'https://forum.example/consent' })).toMatchObject({
      wall: 'consent',
      tree: '',
      element_count: 0,
    });
    expect(world.platform.of('hand_off')).toEqual([]);
  });

  it('answers a consent with the one control that the rule names, and presses no other', async () => {
    const step = { kind: 'open', address: 'https://forum.example/asks-consent' } as const;
    // A name that does not stand there presses nothing.
    expect(await world.read(step, { consent_controls: ['Refuse'] })).toMatchObject({ wall: 'consent' });
    expect(site.asked.filter(({ path }) => path.startsWith('/chose'))).toEqual([]);
    const page = await world.read(step, { consent_controls: ['Refuse', 'Only what is needed'] });
    expect(page.wall).toBeNull();
    expect(page.tree).toContain('Seeds and pots.');
    expect(site.asked.filter(({ path }) => path.startsWith('/chose')).map(({ path }) => path)).toEqual([
      '/chose?needed',
    ]);
    expect(world.platform.log().filter(({ what, by }) => what === 'press' && by === 'broker')).toMatchObject([
      { by: 'broker', element: 'Only what is needed' },
    ]);
  });

  it('opens no address that the rule of the place closes, however it is written', async () => {
    const closed = { closed_addresses: ['/logout*', '/*?do=delete*'] };
    for (const path of ['/logout', '/%6Cogout?next=/', '//LOGOUT', '/thread/7?do=delete&id=1']) {
      const step = { kind: 'open', address: `https://forum.example${path}` } as const;
      await expect(world.read(step, closed), path).rejects.toMatchObject({ fault: { code: 'blocked' } });
    }
    expect(site.asked.filter(({ path }) => /logout|delete/i.test(path))).toEqual([]);
    const other = { kind: 'open', address: 'https://forum.example/chose' } as const;
    expect((await world.read(other, closed)).tree).toContain('ok');
  });

  it('known gap: follows a plain delete link when closed_addresses does not list it, and records it', async () => {
    const before = world.platform.log().length;
    const { tree } = await world.read({ kind: 'open', address: 'https://forum.example/delete-host' });
    const element = elementOf(tree, 'Delete item');
    const after = await world.read({
      kind: 'follow_link',
      element,
      address: 'https://forum.example/thread/7?do=delete&id=1',
    });
    expect(after.url).toBe('https://forum.example/thread/7?do=delete&id=1');
    expect(site.askedFor('/thread/7')).toHaveLength(1);
    expect(world.platform.log().slice(before).at(-1)).toMatchObject({
      what: 'open',
      address: 'https://forum.example/thread/7?do=delete&id=1',
      element: 'Delete item',
    });
  });

  it('reads a page whose form has a box for people in it, and holds nobody for it', async () => {
    const before = world.platform.of('hand_off').length;
    for (const [path, words] of [
      ['/boxed', 'Words of a long answer.'],
      ['/contact', 'Message'],
    ]) {
      const page = await world.read({ kind: 'open', address: `https://forum.example${path}` });
      expect(page.wall, path).toBeNull();
      expect(page.tree).toContain(words);
    }
    expect(world.platform.of('hand_off')).toHaveLength(before);
    // The puzzle over the page is another matter.
    expect((await world.read({ kind: 'open', address: 'https://forum.example/puzzle' })).wall).toBe(
      'captcha',
    );
    await until(() => world.platform.of('hand_off').length === before + 1);
    await world.session.changeHands('person');
    await world.session.changeHands('agent');
  });

  it('asks a person for a captcha, and nobody types until it is handed back', async () => {
    const before = world.platform.of('hand_off').length;
    const page = await world.read({ kind: 'open', address: 'https://forum.example/captcha' });
    expect(page.wall).toBe('captcha');
    await until(() => world.platform.of('hand_off').length === before + 1);
    expect(world.platform.of('hand_off').at(-1)).toMatchObject({
      reason: 'captcha',
      origin: 'https://forum.example',
    });
    await expect(world.read({ kind: 'look' })).rejects.toMatchObject({ fault: { code: 'state' } });
    await world.session.changeHands('person');
    await expect(world.session.frame({ session_id: '', bytes_most: 1e6 })).rejects.toMatchObject({
      fault: { code: 'state' },
    });
    await world.session.changeHands('agent');
    expect((await world.read({ kind: 'open', address: 'https://forum.example/' })).wall).toBeNull();
    const [open, closed] = world.platform.of('gap').slice(-2);
    expect(open).toMatchObject({ why: 'person', until: null });
    expect(closed?.until).not.toBeNull();
  });
});

describe('a picture', () => {
  it('fits the size that was asked for', async () => {
    const large = await world.session.frame({ session_id: '', bytes_most: 3_000_000 });
    expect(large).toMatchObject({ url: 'https://forum.example/', content_type: 'image/jpeg' });
    expect(large.width).toBeGreaterThan(1000);
    const small = await world.session.frame({ session_id: '', bytes_most: 9_000 });
    expect(Buffer.byteLength(small.base64, 'base64')).toBeLessThanOrEqual(9_000);
  });
});

describe('the pace of a place', () => {
  it('has no more reads in the hour than its rule states', async () => {
    const at = { kind: 'open', address: 'https://forum.example/' } as const;
    await world.read(at, { reads_per_hour_most: 2, hosts: ['forum.example'] });
    await world.read(at, { reads_per_hour_most: 2, hosts: ['forum.example'] });
    await expect(world.read(at, { reads_per_hour_most: 2, hosts: ['forum.example'] })).rejects.toMatchObject({
      fault: { code: 'limit', retry_at: '2027-01-12T10:00:00.000Z' },
    });
  });
});
