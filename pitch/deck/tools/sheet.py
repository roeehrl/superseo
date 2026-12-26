#!/usr/bin/env python3
# sheet.py OUT W name name ... -> look/OUT.jpg: cuts side by side, each W wide, padded to the tallest
import sys, subprocess
import pathlib as _p
D=str(_p.Path(__file__).resolve().parent.parent)+''
out, w, names = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
dims={}
for line in open(D+'/img/manifest.tsv'):
    p=line.rstrip('\n').split('\t'); dims[p[0]]=(int(p[4]),int(p[5]))
hs=[(dims[n][1]*w//dims[n][0])//2*2 for n in names]
mh=max(hs)
cmd=['ffmpeg','-y','-v','error']
f=''; lab=''
for i,n in enumerate(names):
    cmd+=['-i',f'{D}/img/{n}.jpg']
    f+=f'[{i}:v]scale={w}:{hs[i]},pad={w}:{mh}:0:0:color=0x333333[v{i}];'; lab+=f'[v{i}]'
if len(names)==1: f=f.rstrip(';'); m='[v0]'
else: f+=f'{lab}hstack=inputs={len(names)}[o]'; m='[o]'
cmd+=['-filter_complex',f,'-map',m,'-q:v','4',f'{D}/look/{out}.jpg']
subprocess.run(cmd,check=True)
print(out, f'{w*len(names)}x{mh}')
