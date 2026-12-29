# usage: mls.py <parquet> <out> <part> <parts> <every> ; real speech -> f/<out><part>.npz (float16)
import sys,io,numpy as np,soundfile as sf,pyarrow.parquet as pq; from features import feats
from scipy.signal import resample_poly
src,out,p,n,ev=sys.argv[1],sys.argv[2],*map(int,sys.argv[3:6]); rng=np.random.default_rng(p); F=[];sec=0;i=-1;clean=out.startswith('test')
for b in pq.ParquetFile(src).iter_batches(batch_size=64,columns=['audio']):
  for a in b.column(0):
    i+=1
    if i%n!=p or (i//n)%ev: continue
    x,sr=sf.read(io.BytesIO(a.as_py()['bytes']),dtype='float32')
    if x.ndim>1: x=x[:,0]
    if sr!=16000: x=resample_poly(x,16000,sr).astype(np.float32)
    sec+=len(x)/16000
    if not clean:
      x=x/(np.abs(x).max()+1e-6)*10**rng.uniform(-1.6,-.05)
      if rng.random()<.4: x=x+rng.standard_normal(len(x)).astype(np.float32)*x.std()*10**(-rng.uniform(5,25)/20)
    F.append(feats(np.clip(x,-1,1)))
np.savez(f'f/{out}{p}.npz',X=np.concatenate(F).astype(np.float16),L=np.array([len(a) for a in F]),sec=sec); print(out,p,len(F),round(sec/3600,2),'h',flush=True)
