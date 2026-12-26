#!/usr/bin/env python3
# build.py: src/<id>.html (with macros) -> project/slides/<id>.html
import json, re, os, sys
import pathlib as _p
D=str(_p.Path(__file__).resolve().parent.parent)+''
A=json.load(open(D+'/img/assets.json'))
deck=json.load(open(D+'/project/deck.json'))
bad=['runway','inaction','nimerpay','nimerpam','revolutionary','seamless','powerful','game-changing','supercharge','unlock',' law','legal','lawyer']
def img(m):
    body=m.group(1).strip()
    head,alt=[s.strip() for s in body.split('|',1)]
    parts=head.split()
    name,w=parts[0],int(parts[1]); cls='phone' if 'phone' in parts[2:] else 'shot'
    a=A[name]; h=round(w*a['h']/a['w'])
    k=3 if a['screen']=='PhoneToday' else 1
    if w/a['w'] < 0.8 and k==1: print(f'  !! {name} shown at {w/a["w"]:.2f} of mockup size')
    return f'<img class="{cls}" src="/_blob/{a["id"]}" width="{w}" height="{h}" alt="{alt}">'
def top(m):
    b=m.group(1).strip()
    if '|' in b:
        e=b.split('|')[0].strip()
        return f'<div class="top"><p class="eyebrow">{e}</p><p class="tag">DESIGN MOCKUP · SAMPLE DATA</p></div>'
    return f'<div class="top"><p class="eyebrow">{b}</p></div>'
def foot(m):
    return f'<div class="foot"><p class="ft">SuperSEO · the pitch</p><p class="ft">{m.group(1).strip()}</p><div class="pgn"></div></div>'
def src(m):
    return f'<div class="src"><x-shape kind="diamond" class="dia"></x-shape><p class="srct">{m.group(1).strip()}</p></div>'
n=0
for sid in deck['order']:
    p=f'{D}/src/{sid}.html'
    if not os.path.exists(p): continue
    t=open(p).read()
    t=re.sub(r'\{\{img (.*?)\}\}',img,t,flags=re.S)
    t=re.sub(r'\{\{top (.*?)\}\}',top,t)
    t=re.sub(r'\{\{foot (.*?)\}\}',foot,t)
    t=re.sub(r'\{\{src (.*?)\}\}',src,t)
    assert '{{' not in t, sid
    assert t.count('<section')==1 and f'<section id="{sid}"' in t and t.strip().endswith('</section>'), sid
    low=re.sub(r'<[^>]+>',' ',t).lower()
    for w in bad:
        if w in low: print(f'  !! {sid}: word "{w.strip()}"')
    for fs in re.findall(r'font-size:\s*(\d+)px',t):
        if int(fs)<24: print(f'  !! {sid}: font-size {fs}')
    open(f'{D}/project/slides/{sid}.html','w').write(t.strip()+'\n'); n+=1
missing=[s for s in deck['order'] if not os.path.exists(f'{D}/project/slides/{s}.html')]
print(n,'built; missing:',missing)
