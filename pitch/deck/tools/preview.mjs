// preview.mjs [id ...] : render slides locally (approximation of the viewer) and report overflow
import { launch } from '../../engine/cdp.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const D = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const deck = JSON.parse(readFileSync(`${D}/project/deck.json`, 'utf8'));
const assets = JSON.parse(readFileSync(`${D}/img/assets.json`, 'utf8'));
const byId = Object.fromEntries(Object.entries(assets).map(([n, a]) => [a.id, n]));
const want = process.argv.slice(2);
const ids = deck.order.filter((id) => existsSync(`${D}/project/slides/${id}.html`));
const shim = `* { margin: 0 } body { font: 32px/1.2 sans-serif; background:#000 }
body > section { width: 1920px !important; height: 1080px !important; overflow: hidden !important; box-sizing: border-box !important; position: relative; isolation: isolate }
h1 { font-size: 96px; font-weight: 600 } h2 { font-size: 64px; font-weight: 600 } h3 { font-size: 44px; font-weight: 600 }
p, li, h1, h2, h3, td, th { overflow-wrap: break-word; text-wrap: pretty }
table { width: 100%; border-collapse: separate; border-spacing: 0; border: solid #0003; border-width: 2px 0 0 2px }
th, td { padding: .35em .6em; text-align: left; border: solid #0003; border-width: 0 2px 2px 0 }
x-shape, x-icon, x-embed { display: block }`;
const links = Object.values(deck.faces).map((f) => `<link rel="stylesheet" href="${f.href}">`).join('\n');
const secs = ids.map((id) => readFileSync(`${D}/project/slides/${id}.html`, 'utf8')
  .replace(/\/_blob\/([0-9a-f]{32})/g, (m, h) => `file://${D}/img/${byId[h]}.jpg`)).join('\n');
writeFileSync(`${D}/preview/page.html`, `<!DOCTYPE html><html><head><meta charset="utf-8">${links}<style>${shim}</style><style>${readFileSync(`${D}/project/deck.css`, 'utf8')}</style></head><body>${secs}</body></html>`);
const page = await launch({ width: 1920, height: 1080, scale: 0.5 });
await page.goto(`file://${D}/preview/page.html`);
await page.eval(`(async()=>{ await document.fonts.ready; await Promise.all([...document.images].map(i=>i.complete?1:new Promise(r=>{i.onload=i.onerror=r}))); await new Promise(r=>setTimeout(r,400)); })()`);
const rep = await page.eval(`JSON.stringify([...document.querySelectorAll('body > section')].map((s,i)=>{
  const r0=s.getBoundingClientRect(); let maxB=0,maxR=0,minL=9999,who='',bad=[];
  for(const e of s.querySelectorAll('*')){ if(e.closest('.foot')) continue; const r=e.getBoundingClientRect(); if(!r.width&&!r.height) continue;
    const b=r.bottom-r0.top, rr=r.right-r0.left, l=r.left-r0.left;
    if(b>maxB){maxB=b; who=String(e.className||e.tagName);} if(rr>maxR)maxR=rr; if(l<minL)minL=l;
    if(e.tagName==='IMG' && !e.naturalWidth) bad.push('img not loaded');
  }
  const h=s.querySelector('.h'); const hl=h?Math.round(h.getBoundingClientRect().height/60.5):0;
  return {i:i+1,id:s.id,bottom:Math.round(maxB),right:Math.round(maxR),left:Math.round(minL),hl,who,bad:[...new Set(bad)]};
}))`);
for (const r of JSON.parse(rep)) {
  if (want.length && !want.includes(r.id)) continue;
  const flag = (r.bottom > 920 || r.right > 1792 || r.left < 128 || r.bad.length) ? '  <<<< ' + r.who : '';
  console.log(String(r.i).padStart(2), r.id.padEnd(14), 'bottom', r.bottom, 'right', r.right, 'left', r.left, 'h-lines', r.hl, r.bad.join(','), flag);
}
let n = 0;
for (const id of ids) {
  n++;
  if (want.length && !want.includes(id)) continue;
  await page.eval(`window.scrollTo(0, document.getElementById('${id}').offsetTop)`);
  await new Promise((r) => setTimeout(r, 120));
  writeFileSync(`${D}/preview/${String(n).padStart(2, '0')}-${id}.jpg`, await page.shot('jpeg', 88));
}
await page.close();
