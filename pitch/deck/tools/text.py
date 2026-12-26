#!/usr/bin/env python3
# text.py id... : the visible text of slides (alt text left out), with the pictures used
import re, sys, json, html
import pathlib as _p
D=str(_p.Path(__file__).resolve().parent.parent)+''
order=json.load(open(D+'/project/deck.json'))['order']
A=json.load(open(D+'/img/assets.json')); byid={a['id']:n for n,a in A.items()}
ids=sys.argv[1:] or order
for n,i in enumerate(order,1):
    if i not in ids: continue
    t=open(f'{D}/project/slides/{i}.html').read()
    imgs=[byid.get(m,'?') for m in re.findall(r'/_blob/([0-9a-f]{32})',t)]
    t=re.sub(r'<img[^>]*>','',t)
    t=re.sub(r'<div class="foot">.*?</div></div>','',t,flags=re.S)
    t=re.sub(r'</(p|h1|h2|h3|td|th|tr|li)>','\n',t)
    t=re.sub(r'<[^>]+>','',t)
    t=html.unescape(t)
    lines=[l.strip() for l in t.split('\n') if l.strip()]
    print(f'=== {n} {i}  [{", ".join(f"{x} ({A[x]['screen']})" for x in imgs if x in A)}]')
    for l in lines: print('  '+l)
