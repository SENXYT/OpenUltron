# positives and hard negatives -> features. usage: mk.py <train|val|testde> <part> <parts>
import sys,glob,numpy as np,soundfile as sf; from features import *
which,p,n=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); rng=np.random.default_rng(p+len(which)*100)
fs=sorted(glob.glob('fltr/**/*.wav',recursive=True)) if which=='train' else sorted(glob.glob('flte/**/*.wav',recursive=True))
def load():
  for f in sorted(glob.glob('g/de-*.npz')+glob.glob('g/P*.npz')+glob.glob('g/*ryan*.npz')):
    d=np.load(f)
    for k in d.files:
      kind,v,a,b,t=k.split('|') if k.count('|')==4 else (k.split('|')+['Ultron'])[:5]
      if 'lib' in v: grp='val' if int(a)%8==0 else 'train'
      elif 'kerstin' in v or 'karlsson' in v or 'thorsten' in v or 'ryan' in v: grp='testde'
      else: grp='train'
      if grp==which: yield kind,v,t,d[k]
def speech(m):
  x,_=sf.read(fs[rng.integers(len(fs))],dtype='float32'); s=rng.integers(0,max(1,len(x)-m)); y=x[s:s+m]; y=np.pad(y,(0,m-len(y))); return y/(np.abs(y).max()+1e-4)*.5
def room(x):
  t=rng.uniform(.05,.5); L=int(16000*t); h=rng.standard_normal(L)*np.exp(-6.9*np.arange(L)/L); h[0]=0; h*=rng.uniform(.02,.25)/np.sqrt((h**2).sum()+1e-9)*3; h[0]=1
  m=len(x)+L; m2=1<<int(np.ceil(np.log2(m))); return np.fft.irfft(np.fft.rfft(x,m2)*np.fft.rfft(h,m2),m2)[:len(x)]
def noise(m):
  c=rng.integers(4)
  if c==0: y=rng.standard_normal(m)
  elif c==1: y=np.cumsum(rng.standard_normal(m)); y-=np.linspace(y[0],y[-1],m)
  elif c==2: y=speech(m)+speech(m)
  else: t=np.arange(m)/16000; y=sum(np.sin(2*np.pi*rng.uniform(80,1500)*t*(1+.02*np.sin(2*np.pi*rng.uniform(.2,3)*t)))*rng.uniform(.2,1)*(np.sin(2*np.pi*rng.uniform(.5,4)*t)>0) for _ in range(5))
  return y/(y.std()+1e-6)
P=[];N=[];G=[];NG=[];i=-1; W=16
for kind,v,t,x in load():
  i+=1
  if i%n!=p: continue
  isword=kind=='pos' and t in ('Ultron','Ultron!','Ultron?')
  if 'vits' in v and not isword and kind=='pos': continue   # whole sentences: only for the final test
  o=x
  for rep in range(1 if 'lib' in v else {'train':4,'val':1,'testde':1}[which]):
    x=o
    if which!='testde' and rng.random()<.7: # another voice: higher or lower, faster or slower
      r=rng.uniform(.8,1.25); x=np.interp(np.arange(0,len(o)-1,r),np.arange(len(o)),o).astype(np.float32)
    if which!='testde' and rng.random()<.5: # another microphone
      q=rng.uniform(-.6,.8); x=np.append(x[0],x[1:]-q*x[:-1]).astype(np.float32); x=x/(np.abs(x).max()+1e-6)*.5
    lead=int(16000*rng.uniform(1.2,2.0)); tail=int(16000*.9)
    y=np.zeros(lead+len(x)+tail); g=10**rng.uniform(-1.3,0)
    a=lead; y[a:a+len(x)]+=x*g
    if rng.random()<.35: # speech right before
      gap=int(16000*rng.uniform(.03,.5)); s=speech(lead-gap); y[:lead-gap]+=s*g*rng.uniform(.5,1.1)
    if rng.random()<.55: gap=int(16000*rng.uniform(.0,.35)); s=speech(tail); y[a+len(x)+gap:]+=s[:tail-gap]*g
    if rng.random()<.6: y=room(y)
    snr=rng.uniform(3,30); y=y+noise(len(y))*(x.std()*g)*10**(-snr/20)
    y=np.clip(y,-1,1).astype(np.float32); f=feats(y); end=(a+len(x)-250)/1280  # word end in steps
    for j in range(W-1,len(f)):
      e=(12400+1280*j)/1280 # where window j ends
      w=f[j-W+1:j+1]
      if isword:
        if 0.5<=e-end<=5.5: P.append(w); G.append(i)
        elif e-end<-6: N.append(w) if rng.random()<.15 else None
      elif kind=='neg' and rng.random()<.6: N.append(w); NG.append(i)
np.savez(f'f/w_{which}{p}.npz',P=np.array(P,np.float32),N=np.array(N,np.float32),G=np.array(G)); print(which,p,len(P),len(N))
