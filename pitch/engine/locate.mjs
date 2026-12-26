// Finds where things are on a mockup, so the camera and the highlights are exact.
// A target is one of:
//   "top"                       the top of the screen
//   "full"                      the whole board
//   {rect:[x,y,w,h]}            given by hand, in the mockup's own pixels
//   {text:"...", nth:0, closest:".card", up:0, pad:8}
//   {sel:".kpis", nth:0}
//   [target, target]            the box around several
import { launch } from './cdp.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
export const SIZES = JSON.parse(readFileSync(join(ROOT, 'pitch', 'shots2x', 'sizes.json'), 'utf8'));

const FINDER = `(specs) => {
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const byText = (text) => {
    const want = norm(text);
    const out = [];
    const all = document.querySelectorAll('body *');
    for (const e of all) {
      if (e.tagName === 'SCRIPT' || e.tagName === 'STYLE') continue;
      const t = norm(e.textContent);
      if (!t.includes(want) || !vis(e)) continue;
      let deeper = false;
      for (const c of e.children) { if (norm(c.textContent).includes(want) && vis(c)) { deeper = true; break; } }
      if (!deeper) out.push(e);
    }
    return out;
  };
  const one = (spec) => {
    if (spec.rect) return { x: spec.rect[0], y: spec.rect[1], w: spec.rect[2], h: spec.rect[3], how: 'rect' };
    let els = spec.text ? byText(spec.text) : [...document.querySelectorAll(spec.sel)].filter(vis);
    if (spec.within) {
      const hosts = byText(spec.within).map((h) => h.closest(spec.withinClosest || '.card') || h);
      els = els.filter((e) => hosts.some((h) => h.contains(e)));
    }
    let e = els[spec.nth || 0];
    if (!e) return { error: 'not found: ' + JSON.stringify(spec) + ' (' + els.length + ' matches)' };
    if (spec.closest) e = e.closest(spec.closest) || e;
    for (let i = 0; i < (spec.up || 0); i++) e = e.parentElement || e;
    const r = e.getBoundingClientRect();
    const pad = spec.pad == null ? 10 : spec.pad;
    return { x: r.left + scrollX - pad, y: r.top + scrollY - pad, w: r.width + 2 * pad, h: r.height + 2 * pad,
      how: e.tagName.toLowerCase() + (e.className && e.className.baseVal === undefined ? '.' + String(e.className).trim().split(/\\s+/).join('.') : ''),
      matches: els.length };
  };
  return specs.map((spec) => {
    if (Array.isArray(spec)) {
      const rs = spec.map(one);
      const bad = rs.find((r) => r.error);
      if (bad) return bad;
      const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
      const x2 = Math.max(...rs.map((r) => r.x + r.w)), y2 = Math.max(...rs.map((r) => r.y + r.h));
      return { x, y, w: x2 - x, h: y2 - y, how: 'union of ' + rs.length };
    }
    return one(spec);
  });
}`;

// requests: [{screen, specs:[spec,...]}] -> same shape with rects
export async function locate(requests) {
  const page = await launch({ width: 1440, height: 900 });
  const out = [];
  try {
    for (const rq of requests) {
      const size = SIZES[rq.screen];
      if (!size) { out.push({ screen: rq.screen, rects: rq.specs.map(() => ({ error: 'no such screen: ' + rq.screen })) }); continue; }
      const need = rq.specs.filter((s) => typeof s !== 'string');
      let found = [];
      if (need.length) {
        await page.size(size.w, size.h, 1);
        await page.goto(pathToFileURL(join(ROOT, 'mockups', 'project', rq.screen + '.dc.html')).href);
        await page.eval('document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 350)))');
        found = await page.eval(`(${FINDER})(${JSON.stringify(need)})`);
      }
      let k = 0;
      const rects = rq.specs.map((s) => {
        if (s === 'full') return { x: 0, y: 0, w: size.w, h: size.h, how: 'full' };
        if (s === 'top') return { x: 0, y: 0, w: size.w, h: Math.min(size.h, Math.round(size.w * 0.452)), how: 'top' };
        const r = found[k++];
        if (r.error) return r;
        const x = Math.max(0, r.x), y = Math.max(0, r.y);
        return { ...r, x, y, w: Math.min(size.w - x, r.w), h: Math.min(size.h - y, r.h) };
      });
      out.push({ screen: rq.screen, rects });
    }
  } finally { await page.close(); }
  return out;
}

// Command line: node locate.mjs Screen '<json spec>' ['<json spec>' ...]   or   node locate.mjs Screen --texts
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [screen, ...rest] = process.argv.slice(2);
  if (rest[0] === '--cards') {
    const page = await launch({ width: 1440, height: 900 });
    const size = SIZES[screen];
    await page.size(size.w, size.h, 1);
    await page.goto(pathToFileURL(join(ROOT, 'mockups', 'project', screen + '.dc.html')).href);
    await page.eval('document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 350)))');
    const rows = await page.eval(`[...document.querySelectorAll('.pagehead,.card,.panel,.well,.kpis,.sechead,.note,table,.list,.modal,.agentbar,h2')].filter(e=>e.getBoundingClientRect().height>1).map(e=>{const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top+scrollY),Math.round(r.width),Math.round(r.height)].join(',')+'  '+e.tagName.toLowerCase()+'.'+String(e.className).split(/\\s+/).slice(0,2).join('.')+'  '+(e.textContent||'').replace(/\\s+/g,' ').trim().slice(0,70)})`);
    console.log(`${screen}  ${size.w} x ${size.h}`);
    for (const r of rows) console.log('  ' + r);
    await page.close();
  } else {
    const specs = rest.map((s) => (s === 'top' || s === 'full' ? s : JSON.parse(s)));
    const [res] = await locate([{ screen, specs }]);
    res.rects.forEach((r, i) => console.log(JSON.stringify(specs[i]), '->', r.error ? r.error : `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}x${Math.round(r.h)}  ${r.how}${r.matches > 1 ? '  (' + r.matches + ' matches)' : ''}`));
  }
}
