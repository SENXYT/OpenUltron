# real speech -> features; every clip at a random loudness, half with noise. usage: bg.py <dir> <out> <part> <parts> <max>
import sys,glob,soundfile as sf,numpy as np; from features import *
d,out,p,n,mx=sys.argv[1],sys.argv[2],*map(int,sys.argv[3:6]); rng=np.random.default_rng(p); F=[];sec=0
for i,f in enumerate(sorted(glob.glob(d+'/**/*.wav',recursive=True))[:mx]):
  if i%n!=p: continue
  x,_=sf.read(f,dtype='float32'); sec+=len(x)/16000
  if 'dev' not in out and 'test' not in out:
    x=x/(np.abs(x).max()+1e-6)*10**rng.uniform(-1.6,-.05)
    if rng.random()<.4: x=x+rng.standard_normal(len(x)).astype(np.float32)*x.std()*10**(-rng.uniform(5,25)/20)
  F.append(feats(np.clip(x,-1,1)))
np.savez(f'f/{out}{p}.npz',X=np.concatenate(F),L=np.array([len(a) for a in F]),sec=sec); print(out,p,len(F),round(sec/60),'min')
