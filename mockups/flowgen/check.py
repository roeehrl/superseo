#!/usr/bin/env python3
"""Measure the written diagrams in a real browser: no text cut, no unplanned wrap.

  python3 flowgen/check.py            all fragments in screens/flows
  python3 flowgen/check.py FlowLoop   one

Loads each fragment with the kit's stylesheet and fonts in headless Chrome and reports every
card whose label is wider or taller than its box or wraps onto more lines than were written,
every diamond whose text leaves the diamond, and every label that wraps or overflows.
"""
import html, json, re, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FONTS = ("https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800"
         "&amp;family=IBM+Plex+Mono:wght@400;500;600"
         "&amp;family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400"
         "&amp;family=Newsreader:ital,opsz,wght@0,6..72,400;1,6..72,400;1,6..72,500&amp;display=swap")
JS = r"""
function run() {
  var root = document.querySelector('.sx'), out = [], R = root.getBoundingClientRect();
  var kids = root.children;
  for (var i = 0; i < kids.length; i++) {
    var el = kids[i];
    if (el.tagName !== 'DIV') continue;
    if (el.className && el.className !== 'eyebrow') continue;
    var cs = getComputedStyle(el), r = el.getBoundingClientRect();
    var text = el.textContent.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    var brs = el.querySelectorAll('br').length;
    var lh = parseFloat(cs.lineHeight);
    if (cs.display === 'flex') {
      var sp = el.firstElementChild, s = sp.getBoundingClientRect();
      var pl = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), pt = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth);
      var rg = document.createRange(); rg.selectNodeContents(sp);
      var rects = rg.getClientRects(), maxw = 0;
      var lines = Math.round(s.height / lh);
      if (cs.clipPath && cs.clipPath !== 'none') {
        var cx = r.left + r.width / 2, cy = r.top + r.height / 2, worst = 0;
        for (var j = 0; j < rects.length; j++) {
          var q = rects[j];
          [[q.left, q.top], [q.right, q.top], [q.left, q.bottom], [q.right, q.bottom]].forEach(function (p) {
            var v = Math.abs(p[0] - cx) / (r.width / 2) + Math.abs(p[1] - cy) / (r.height / 2);
            if (v > worst) worst = v;
          });
        }
        if (worst > 0.97) out.push('diamond "' + text + '": text reaches ' + worst.toFixed(2) + ' of the diamond');
      } else {
        for (var j = 0; j < rects.length; j++) maxw = Math.max(maxw, rects[j].width);
        var room = r.width - 2 * pl, roomh = r.height - 2 * pt;
        if (s.width > room + 0.5 || maxw > room + 0.5) out.push('card "' + text + '": text ' + Math.ceil(Math.max(s.width, maxw)) + 'px wide, room ' + room);
        if (s.height > roomh + 0.5) out.push('card "' + text + '": text ' + s.height + 'px tall, room ' + roomh);
        if (room - maxw < 6) out.push('tight: card "' + text + '": ' + (room - maxw).toFixed(1) + 'px to spare');
      }
      if (lines !== brs + 1) out.push('card "' + text + '": written as ' + (brs + 1) + ' lines, renders as ' + lines);
    } else {
      var lines2 = Math.round(r.height / lh);
      if (el.scrollWidth > el.clientWidth + 1) out.push('label "' + text + '": ' + el.scrollWidth + 'px wide in ' + el.clientWidth);
      if (lines2 !== brs + 1) out.push('label "' + text + '": wraps to ' + lines2 + ' lines');
      if (cs.textAlign === 'center' || cs.whiteSpace === 'nowrap') {
        var rg2 = document.createRange(); rg2.selectNodeContents(el);
        var b = rg2.getBoundingClientRect();
        if (b.width > r.width + 0.5 && cs.whiteSpace !== 'nowrap') out.push('label "' + text + '": text ' + Math.ceil(b.width) + 'px in ' + r.width);
        if (b.right > R.right - 64 + 0.5) out.push('label "' + text + '": runs into the right margin (' + Math.ceil(b.right) + ')');
      }
    }
    if (r.left < 63.5 || r.top < 63.5 || r.right > R.width - 63.5 || r.bottom > R.height - 63.5)
      out.push('"' + text + '": nearer than 64px to the edge');
  }
  var pre = document.createElement('pre'); pre.id = 'flowcheck'; pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
}
window.addEventListener('load', function () { (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () { setTimeout(run, 80); }); });
"""


def check(path, css):
    text = path.read_text()
    body = re.sub(r"\A\s*<!--.*?-->", "", text, flags=re.S)
    page = (f'<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="{FONTS}">'
            f"<style>body{{margin:0}}\n{css}</style></head><body>{body}<script>{JS}</script></body></html>")
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / "page.html"
        f.write_text(page)
        r = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
                            "--no-default-browser-check", f"--user-data-dir={td}/ud", "--window-size=1600,900",
                            "--virtual-time-budget=9000", "--dump-dom", f.as_uri()], capture_output=True, text=True, timeout=90)
    m = re.search(r'<pre id="flowcheck">(.*?)</pre>', r.stdout, re.S)
    if not m:
        return ["could not measure"]
    return json.loads(html.unescape(m.group(1)))


def main():
    css = (ROOT / "kit" / "kit.css").read_text()
    want = sys.argv[1:]
    files = sorted((ROOT / "screens" / "flows").glob("*.html"))
    bad = 0
    for p in files:
        if want and p.stem not in want:
            continue
        res = check(p, css)
        hard = [x for x in res if not x.startswith("tight:")]
        bad += len(hard)
        print(f"{p.stem}: {len(hard)} problems" + ("" if not res else ""))
        for x in res:
            print("   " + x)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
