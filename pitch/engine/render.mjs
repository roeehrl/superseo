// Turns a video description (videos/<id>.json) into a narrated film.
//   node engine/render.mjs <id> [--draft] [--beats 3-9] [--stills 1.5,8,20] [--workers 8] [--check] [--todo]
//   --draft   use the Mac's own voice for any beat whose narration clip is missing (for timing only)
//   --check   resolve every target on the mockups and print problems, render nothing
//   --todo    write audio/<id>/todo.json: the narration clips still to be made
import { launch } from './cdp.mjs';
import { locate, SIZES } from './locate.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const PITCH = join(HERE, '..');
const args = process.argv.slice(2);
const id = args[0];
const flag = (n) => args.includes('--' + n);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const FPS = 30, LEAD = 0.3, TAIL = 0.45;

const film = JSON.parse(readFileSync(join(PITCH, 'videos', id + '.json'), 'utf8'));
const PRON = JSON.parse(readFileSync(join(PITCH, 'videos', 'pronounce.json'), 'utf8'));
const ttsText = (b) => {
  let s = b.tts || b.say;
  for (const [a, z] of Object.entries(PRON)) s = s.split(a).join(z);
  return s;
};
const sh = (cmd, a, o = {}) => execFileSync(cmd, a, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, ...o }).toString();
const dur = (f) => parseFloat(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));

// ---- 1. where things are on the mockups
const reqs = new Map();
const push = (screen, spec) => { if (!reqs.has(screen)) reqs.set(screen, []); reqs.get(screen).push(spec); return reqs.get(screen).length - 1; };
const refs = [];
film.beats.forEach((b, i) => {
  if (!b.id) b.id = 'b' + String(i + 1).padStart(3, '0');
  if (b.v.kind !== 'screen') return;
  const r = { beat: b, focus: push(b.v.screen, b.v.focus || 'top'), marks: (b.v.marks || []).map((m) => push(b.v.screen, m)) };
  refs.push(r);
});
const located = await locate([...reqs].map(([screen, specs]) => ({ screen, specs })));
const rectOf = (screen, n) => located.find((l) => l.screen === screen).rects[n];
let problems = 0;
for (const r of refs) {
  const v = r.beat.v, size = SIZES[v.screen];
  const f = rectOf(v.screen, r.focus);
  const ms = r.marks.map((n) => rectOf(v.screen, n));
  for (const x of [f, ...ms]) if (x.error) { problems++; console.log(`!! ${r.beat.id} ${v.screen}: ${x.error}`); }
  if (flag('check') && !f.error) console.log(`${r.beat.id.padEnd(8)} ${v.screen.padEnd(24)} focus ${Math.round(f.x)},${Math.round(f.y)} ${Math.round(f.w)}x${Math.round(f.h)} ${f.how || ''}` + (ms.length ? '  marks ' + ms.map((m) => m.error ? 'ERR' : `${Math.round(m.w)}x${Math.round(m.h)}@${Math.round(m.x)},${Math.round(m.y)}`).join(' ') : ''));
  if (!size) continue;
  Object.assign(v, { focus: f, marks: ms, bw: size.w, bh: size.h, img: `../shots2x/${v.screen}.png`,
    label: v.label || size.title, fit: v.fit || (v.screen.startsWith('Flow') ? 'contain' : 'width') });
}
for (const b of film.beats) if (b.v.kind === 'phones') for (const p of b.v.phones) { if (!SIZES[p.screen]) { problems++; console.log(`!! ${b.id}: no such screen ${p.screen}`); } p.img = `../shots2x/${p.screen}.png`; p.label = p.label || (SIZES[p.screen] || {}).title; }
if (problems) { console.log(`${problems} problem(s)`); process.exit(1); }
if (flag('check')) {
  const words = film.beats.reduce((n, b) => n + (b.say ? b.say.split(/\s+/).length : 0), 0);
  const long = film.beats.filter((b) => b.say && b.say.split(/\s+/).length > 42).map((b) => b.id);
  const caps = film.beats.filter((b) => b.caption && b.caption.replace(/<[^>]+>/g, '').length > 74).map((b) => b.id);
  console.log(`ok: ${film.beats.length} beats, ${refs.length} on mockups, ${words} words, about ${(words / 150 + film.beats.length * 0.0125).toFixed(1)} min`);
  if (long.length) console.log('narration over 42 words: ' + long.join(' '));
  if (caps.length) console.log('caption over 74 characters: ' + caps.join(' '));
  const ids = film.beats.map((b) => b.id); const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) console.log('duplicate ids: ' + dup.join(' '));
}

// ---- 2. narration
const adir = join(PITCH, 'audio', id); mkdirSync(adir, { recursive: true });
const tmp = join(PITCH, 'engine', '.tmp', id); mkdirSync(tmp, { recursive: true });
const todo = [];
for (const b of film.beats) {
  if (!b.say) continue;
  const f = join(adir, b.id + '.mp3');
  if (!existsSync(f)) todo.push({ beat: b.id, file: f, text: ttsText(b) });
}
if (flag('todo')) {
  writeFileSync(join(adir, 'todo.json'), JSON.stringify(todo, null, 1));
  const chars = film.beats.filter((b) => b.say).reduce((n, b) => n + ttsText(b).length, 0);
  console.log(`${todo.length} clips to make, ${todo.reduce((n, t) => n + t.text.length, 0)} characters (whole film: ${chars} characters)`);
  process.exit(0);
}
if (flag('check')) process.exit(0);
if (todo.length && !flag('draft') && !opt('stills')) { console.log(`${todo.length} narration clips are missing. Make them, or pass --draft.`); process.exit(1); }
const wavs = [];
let t = 0;
for (const b of film.beats) {
  const wav = join(tmp, b.id + '.wav');
  const lead = b.lead ?? LEAD, tail = b.tail ?? TAIL;
  if (opt('stills')) {            // looking only: no sound is made, lengths are estimated
    const d = b.say ? lead + Math.max(2, b.say.split(/\s+/).length * 0.38) + tail : (b.hold ?? 3);
    b.t0 = t; b.t1 = t + d; t += d; b.speech = [lead, d - tail];
    continue;
  }
  if (b.say) {
    let src = join(adir, b.id + '.mp3');
    if (!existsSync(src)) {
      src = join(tmp, b.id + '.aiff');
      sh('say', ['-v', 'Daniel', '-r', '172', '-o', src, ttsText(b)]);
    }
    const d = dur(src);
    sh('ffmpeg', ['-y', '-v', 'error', '-i', src, '-af', `adelay=${Math.round(lead * 1000)}:all=1,apad=pad_dur=${tail}`, '-t', String(lead + d + tail), '-ar', '48000', '-ac', '2', wav]);
    b.speech = [lead, lead + d];
  } else {
    sh('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', String(b.hold ?? 3), wav]);
  }
  const d = dur(wav);
  b.t0 = t; b.t1 = t + d; t += d;
  wavs.push(wav);
}
film.total = t; film.fps = FPS;
writeFileSync(join(tmp, 'timed.json'), JSON.stringify(film));
console.log(`${id}: ${film.beats.length} beats, ${(t / 60).toFixed(2)} min`);

// ---- stills, for looking at
const pageUrl = pathToFileURL(join(HERE, 'film.html')).href;
const outDir = join(PITCH, 'out'); mkdirSync(outDir, { recursive: true });
if (opt('stills')) {
  const page = await launch({ width: 1920, height: 1080 });
  await page.goto(pageUrl);
  const spec = opt('stills');
  const times = spec.startsWith('beats') ? film.beats.map((b) => b.t0 + (b.t1 - b.t0) * 0.72) : spec.split(',').map((x) => (x.startsWith('b:') ? (() => { const [bid, off] = x.slice(2).split('+'); const b = film.beats.find((bb) => bb.id === bid); return off ? b.t0 + parseFloat(off) : b.t0 + (b.t1 - b.t0) * 0.72; })() : parseFloat(x)));
  const sd = join(outDir, 'stills', id); mkdirSync(sd, { recursive: true });
  await page.eval(`FILM.load(${JSON.stringify(film)}, [${Math.max(0, Math.min(...times) - 2)}, ${Math.max(...times) + 0.1}])`);
  for (const tm of times) {
    const bi = await page.eval(`FILM.seek(${tm})`);
    const f = join(sd, `${film.beats[bi].id}${spec.includes('+') ? '-' + tm.toFixed(2) : ''}.jpg`);
    writeFileSync(f, await page.shot('jpeg', 88));
    console.log(f);
  }
  await page.close();
  process.exit(0);
}

// ---- 3. frames
let beats = film.beats;
let from = 0, to = film.total;
if (opt('beats')) {
  const [a, z] = opt('beats').split('-');
  const ia = beats.findIndex((b) => b.id === a), iz = beats.findIndex((b) => b.id === (z || a));
  from = beats[ia].t0; to = beats[iz].t1;
}
const f0 = Math.round(from * FPS), f1 = Math.round(to * FPS);
const nWorkers = Math.max(1, Math.min(parseInt(opt('workers', '8'), 10), Math.ceil((f1 - f0) / 150)));
const per = Math.ceil((f1 - f0) / nWorkers);
const chunks = [];
for (let w = 0; w < nWorkers; w++) { const a = f0 + w * per, z = Math.min(f1, a + per); if (z > a) chunks.push([a, z]); }
let done = 0;
const started = Date.now();
async function renderChunk([a, z], n) {
  const out = join(tmp, `chunk${String(n).padStart(2, '0')}.mp4`);
  const page = await launch({ width: 1920, height: 1080 });
  await page.goto(pageUrl);
  await page.eval(`FILM.load(${JSON.stringify(film)}, [${a / FPS}, ${z / FPS}])`);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(opt('crf', film.crf ?? 24)), '-g', '300', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-r', String(FPS), out], { stdio: ['pipe', 'ignore', 'inherit'] });
  const closed = new Promise((res) => ff.on('close', res));
  for (let f = a; f < z; f++) {
    await page.eval(`FILM.seek(${(f / FPS).toFixed(5)})`);
    const buf = await page.shot('jpeg', 94);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    done++;
    if (done % 300 === 0) console.log(`  ${done}/${f1 - f0} frames, ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
  ff.stdin.end();
  await closed; await page.close();
  return out;
}
const parts = await Promise.all(chunks.map(renderChunk));
console.log(`frames done in ${((Date.now() - started) / 1000).toFixed(0)} s`);

// ---- 4. sound and the finished file
const alist = join(tmp, 'audio.txt');
writeFileSync(alist, wavs.map((w) => `file '${w}'`).join('\n'));
const narr = join(tmp, 'narration.wav');
sh('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', alist, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', narr]);
const vlist = join(tmp, 'video.txt');
writeFileSync(vlist, parts.map((p) => `file '${p}'`).join('\n'));
const suffix = opt('beats') ? '-part' : (todo.length ? '-draft' : '');
const final = join(outDir, `${film.file || id}${suffix}.mp4`);
const mfile = film.music === undefined ? 'music-bed-long.m4a' : film.music;
const music = mfile && !flag('nomusic') && existsSync(join(PITCH, 'audio', mfile)) ? join(PITCH, 'audio', mfile) : null;
// subtitles
const stamp = (s) => { const ms = Math.round(s * 1000); const p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
let srt = '', n = 0;
for (const b of beats) {
  if (!b.say || b.t1 <= from || b.t0 >= to) continue;
  const parts2 = b.say.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g).map((s) => s.trim()).filter(Boolean);
  const total = parts2.reduce((x, s) => x + s.length, 0);
  let at = b.t0 + b.speech[0];
  const span = b.speech[1] - b.speech[0];
  for (const s of parts2) {
    const d = span * s.length / total;
    srt += `${++n}\n${stamp(at - from)} --> ${stamp(at + d - from)}\n${s}\n\n`;
    at += d;
  }
}
const srtFile = final.replace(/\.mp4$/, '.srt');
writeFileSync(srtFile, srt);

const a = ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', vlist, '-ss', String(from), '-t', String(to - from), '-i', narr];
if (music) {
  a.push('-stream_loop', '-1', '-i', music, '-filter_complex',
    `[2:a]volume=${film.music_gain ?? 0.10},afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, to - from - 3.5)}:d=3.5[m];[1:a][m]amix=inputs=2:duration=first:normalize=0[a]`,
    '-map', '0:v', '-map', '[a]');
} else a.push('-map', '0:v', '-map', '1:a');
// the subtitles also travel inside the file, as a track a player can switch on
const ai = a.indexOf('-filter_complex') >= 0 ? a.indexOf('-filter_complex') : a.indexOf('-map');
a.splice(ai, 0, '-i', srtFile);
a.push('-map', `${music ? 3 : 2}:s`, '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng');
a.push('-c:v', 'copy', '-c:a', 'aac', '-b:a', opt('abr', film.abr ?? '128k'), '-t', String(to - from), '-movflags', '+faststart', final);
sh('ffmpeg', a);

console.log(final, `${(dur(final) / 60).toFixed(2)} min`);
