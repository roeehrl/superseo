// A small client for Chrome's remote debugging channel. No packages needed.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// On a busy machine Chrome can be slow to come up, so starting it is tried a few times.
export async function launch(o = {}) {
  let err;
  for (let n = 0; n < 5; n++) {
    try { return await launchOnce(o); } catch (e) { err = e; await sleep(4000 * (n + 1)); }
  }
  throw err;
}

async function launchOnce({ width = 1920, height = 1080, scale = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'film-'));
  const proc = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--allow-file-access-from-files',
    '--force-color-profile=srgb', `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 900 && !existsSync(portFile); i++) await sleep(50);
  if (!existsSync(portFile)) { proc.kill(); throw new Error('Chrome did not start'); }
  const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
    target = list.find((t) => t.type === 'page');
    if (!target) await sleep(50);
  }
  if (!target) { proc.kill(); throw new Error('Chrome opened no page'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const waiters = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else if (m.method) {
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].method === m.method) { waiters[i].res(m.params); waiters.splice(i, 1); }
      }
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const n = ++id;
    pending.set(n, { res, rej });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const once = (method) => new Promise((res) => waiters.push({ method, res }));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  const page = {
    send,
    async goto(url) {
      const loaded = once('Page.loadEventFired');
      await send('Page.navigate', { url });
      await loaded;
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      }
      return r.result.value;
    },
    async size(w, h, s = 1) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: false });
    },
    async shot(format = 'jpeg', quality = 93) {
      const r = await send('Page.captureScreenshot', format === 'png' ? { format } : { format, quality });
      return Buffer.from(r.data, 'base64');
    },
    async close() {
      try { ws.close(); } catch {}
      proc.kill();
      await sleep(150);
      try { rmSync(dir, { recursive: true, force: true }); } catch {}
    },
  };
  return page;
}
