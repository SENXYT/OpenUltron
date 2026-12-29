# the real thing: rows in order, 2 of 3 over the threshold, 2 s of quiet after. usage: stream.py model.pkl
import pickle,sys,glob,numpy as np; from features import feats
m,mu,sd,W=pickle.load(open(sys.argv[1],'rb'))
def score(X): 
  w=np.lib.stride_tricks.sliding_window_view(X,(W,96))[:,0]; return m.predict_proba(((w-mu)/sd).reshape(len(w),-1).astype(np.float32))[:,1]
def fires(s,t,h):
  n=0;q=-1;a=s>t
  for i in range(len(s)):
    if i<=q: continue
    if a[i] and a[max(0,i-2):i+1].sum()>=h: n+=1;q=i+25
  return n
R=[]
for f in (glob.glob('f/dev?.npz')+glob.glob('f/test?.npz')+glob.glob('f/testm?.npz')):
  d=np.load(f); s=0; X=d['X'].astype(np.float32); R.append(score(X)); hrs=0
hrs=sum(float(np.load(f)['sec']) for f in (glob.glob('f/dev?.npz')+glob.glob('f/test?.npz')+glob.glob('f/testm?.npz')))/3600
S=[];rng=np.random.default_rng(1)
for v in ('kerstin-low','karlsson-low','thorsten-medium'):
  d=np.load(f'g/vits-piper-de_DE-{v}.npz')
  for k in d.files:
    x=d[k]; y=np.concatenate([np.zeros(28000),x,np.zeros(12000)]).astype(np.float32); y+=rng.standard_normal(len(y)).astype(np.float32)*.002
    S.append((k.split('|')[0],v,k.split('|')[-1],score(feats(y))))
print('hours',round(hrs,2))
for h in (2,3):
  for t in (.3,.5,.7,.8,.9,.95,.98,.99):
    print('hits',h,'thr',t,'false/h',round(sum(fires(s,t,h) for s in R)/hrs,2),{v:f"{sum(fires(s,t,h)>0 for a,b,c,s in S if a=='pos' and b==v)}/{sum(a=='pos' and b==v for a,b,c,s in S)}" for v in ('kerstin-low','karlsson-low','thorsten-medium')},'neg',sum(fires(s,t,h)>0 for a,b,c,s in S if a=='neg'),flush=True)
