# like train.py, with far more real speech, looked at in full: what fires falsely is shown again. -> model2.pkl
import numpy as np,glob,warnings,time,pickle,sys; warnings.filterwarnings('ignore')
from sklearn.neural_network import MLPClassifier
W=16; rng=np.random.default_rng(int(sys.argv[4]) if len(sys.argv)>4 else 0); T0=time.time()
def w(n):
  d=[np.load(f) for f in sorted(glob.glob(f'f/w_{n}?.npz'))]; return np.concatenate([x['P'] for x in d]),np.concatenate([x['N'] for x in d]),np.concatenate([x['G']+10**6*k for k,x in enumerate(d)])
X=[];S=[];at=0
for f in sorted(glob.glob('f/train?.npz')+glob.glob('f/trainm?.npz')+glob.glob('f/trainn?.npz')):
  d=np.load(f); x=d['X'].astype(np.float16); L=d['L']; c=np.r_[0,np.cumsum(L)[:-1]]
  S+= [np.arange(a,a+l-W+1)+at for a,l in zip(c,L) if l>=W]; X.append(x); at+=len(x)
X=np.concatenate(X); S=np.concatenate(S); print('real speech',round(len(S)*.08/3600,1),'h',flush=True)
P,N,_=w('train'); VP,VN,VG=w('val'); TP,TN,TG=w('testde')
q=X[rng.integers(0,len(X),200000)].astype(np.float32); mu=q.mean(0); sd=q.std(0)+1e-3
nz=lambda a:((a.astype(np.float32)-mu)/sd).reshape(len(a),-1)
P=nz(P);N=nz(N); I=np.arange(W)
bg=lambda s: nz(X[s[:,None]+I])
m=MLPClassifier((64,24),alpha=float(sys.argv[1]) if len(sys.argv)>1 else .01,batch_size=512,learning_rate_init=1e-3,random_state=int(sys.argv[4]) if len(sys.argv)>4 else 0)
def score(a): return m.predict_proba(a)[:,1]
def scan(sub): return np.concatenate([score(bg(sub[i:i+20000])) for i in range(0,len(sub),20000)])
hard=np.zeros(0,int); E=int(sys.argv[2]) if len(sys.argv)>2 else 12
for e in range(E):
  if e>=E*2//3: m.learning_rate_init=3e-4; 
  if hasattr(m,'_optimizer'): m._optimizer.learning_rate_init=1e-3 if e<E*2//3 else 2e-4
  if e: 
    sub=S[rng.integers(0,len(S),250000)]; s=scan(sub); new=sub[np.argsort(-s)[:6000]]; hard=np.unique(np.concatenate([hard,new])); fa=(s>.5).mean()*45000
  else: fa=0
  b=bg(S[rng.integers(0,len(S),60000)]); A=np.concatenate([P,N]+[b]+([bg(hard)]*2 if len(hard) else [])); y=np.r_[np.ones(len(P)),np.zeros(len(A)-len(P))].astype(int)
  o=rng.permutation(len(A))
  for i in range(0,len(o),4096):
    j=o[i:i+4096]; a=A[j]; a=a+rng.standard_normal(a.shape).astype(np.float32)*.25; m.partial_fit(a,y[j],classes=[0,1])
  def utt(a,g,t):
    s=score(nz(a))>t; return round(np.mean([(lambda z:len(z)>1 and (z[:-1]+z[1:]).max()>1)(s[g==u].astype(int)) for u in np.unique(g)]),3)
  if e%3==2 or e==E-1: print(e,int(time.time()-T0),'s; windows>.5 per h',round(fa),'hard',len(hard),{t:(utt(VP,VG,t),utt(TP,TG,t)) for t in (.5,.9)},flush=True)
pickle.dump((m,mu,sd,W),open(sys.argv[3] if len(sys.argv)>3 else 'model2.pkl','wb'))
