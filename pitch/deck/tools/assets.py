#!/usr/bin/env python3
# assets.py: img/manifest.tsv + img/assets*.txt (later files win) -> img/assets.json, checked against file sizes
import json, os, glob
import pathlib as _p
D=str(_p.Path(__file__).resolve().parent.parent)+'/img'
m={}
for l in open(D+'/manifest.tsv'):
    n,s,x,y,w,h=l.rstrip('\n').split('\t'); m[n]={'screen':s,'x':int(x),'y':int(y),'w':int(w),'h':int(h)}
for f in sorted(glob.glob(D+'/assets[0-9]*.txt')):
    for l in open(f):
        if not l.strip(): continue
        n,i,sz=l.split(); m[n]['id']=i; m[n]['size']=int(sz)
bad=[n for n,a in m.items() if 'id' not in a or os.path.getsize(f'{D}/{n}.jpg')!=a['size'] or len(a['id'])!=32]
json.dump(m,open(D+'/assets.json','w'),indent=1)
print(len(m),'assets; not in step with the uploaded file:',bad)
