# many ways each German voice says it. usage: de.py <voice dir> <count>
import sys,random,glob,json,re,numpy as np,os
from piper import PiperVoice, SynthesisConfig
from scipy.signal import resample_poly
import onnxruntime as o
d,n=sys.argv[1],int(sys.argv[2]); p=glob.glob(d+'/*.onnx')[0]; v=PiperVoice.load(p); so=o.SessionOptions(); so.intra_op_num_threads=1; v.session=o.InferenceSession(p,so,providers=['CPUExecutionProvider'])
rng=random.Random(d); C=re.search(r"C=(\[.*?\])",open('libritts.py').read()).group(1); C=eval(C)
S=['Der Arzt macht heute einen Ultraschall','Das ist ultra schnell','Als Ron nach Hause kam','Die Altstadt von Köln','Er wohnt in Ulm','Neutronen und Protonen','Die Zitronen sind sauer','Voll dran','Alter, das ist ein Traum','Hallo Alexa','Okay Google','Hey Siri','Wir holen Strom','Und dann rannte er los','Kultur und Natur','Sie wollte schon','Das sollte schon']
P=['Ultron','Ultron','Ultron','Ultron','Hey Ultron','Hallo Ultron','Okay Ultron','Hey, Ultron','Du, Ultron','Ja, Ultron','Ultronn','Ulltron','Ultrohn']
ns=v.config.num_speakers; out={}; name='de-'+os.path.basename(d).replace('vits-piper-de_DE-','')
def say(t,s):
  a=[c.audio_float_array for c in v.synthesize(t+rng.choice(['!','.','?',',','']),syn_config=SynthesisConfig(speaker_id=s if ns>1 else None,length_scale=rng.uniform(.75,1.35),noise_scale=rng.uniform(.4,.95),noise_w_scale=rng.uniform(.4,1.1)))]
  x=np.concatenate(a); r=rng.uniform(.84,1.19); up,dn=int(round(16000*r/50)),int(round(v.config.sample_rate/50)); x=resample_poly(x,up,dn).astype(np.float32); x/=2*(np.abs(x).max()+1e-6)
  e=np.convolve(np.abs(x),np.ones(400)/400,'same'); on=np.where(e>.02*e.max()+.004)[0]; return x[max(0,on[0]-320):on[-1]+320]
for i in range(n): out[f'pos|{name}|{i%ns}|{i}|Ultron']=say(rng.choice(P),i%ns)
for i in range(int(n*.8)): t=rng.choice(C+S); out[f'neg|{name}|{i%ns}|{i}|{t}']=say(t,i%ns)
np.savez(f'g/{name}.npz',**out); print(name,ns,len(out))
