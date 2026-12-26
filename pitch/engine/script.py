#!/usr/bin/env python3
"""python3 engine/script.py <film id>: the film as a readable script (narration, captions, cards)."""
import json, sys, pathlib
f = json.loads((pathlib.Path(__file__).parent.parent / 'videos' / f'{sys.argv[1]}.json').read_text())
print(f.get('title'), '|', f.get('file'))
ch = None
for b in f['beats']:
    if b.get('chapter') != ch:
        ch = b.get('chapter'); print(f"\n## {ch}")
    v = b['v']; where = v.get('screen') or v['kind']
    print(f"{b['id']} [{where}] {b.get('say') or '(silent)'}")
    cap = b.get('caption') or v.get('cap')
    if cap: print(f"      cap: {cap}")
    if v['kind'] in ('title', 'cards', 'code'):
        d = {k: v[k] for k in v if k not in ('kind', 'key', 'cols', 'size', 'bare', 'show', 'hot')}
        print('      ', json.dumps(d, ensure_ascii=False)[:900])
