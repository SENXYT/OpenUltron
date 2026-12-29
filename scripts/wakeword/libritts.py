import sys,random,numpy as np
from piper import PiperVoice, SynthesisConfig
from scipy.signal import resample_poly
import onnxruntime as o
part,parts=int(sys.argv[1]),int(sys.argv[2])
p='x/vits-piper-en_US-libritts_r-medium/en_US-libritts_r-medium.onnx'
v=PiperVoice.load(p); so=o.SessionOptions(); so.intra_op_num_threads=1; v.session=o.InferenceSession(p,so,providers=['CPUExecutionProvider'])
v.config.espeak_voice='de'; have=v.config.phoneme_id_map
n=v.config.num_speakers; rng=random.Random(part+5); out={}
W=['ˈʊltɹɔn','ˈʊltɹoːn','ˈʊltɾɔn','ˈʌltɹɑːn','ˈʌltɹɔn','ˈʊltɹɑn','ˈʊltʀɔn','ˈʊldɹɔn','ˈʊltʃɹɔn','ˈʌltɹən']
if 'ʀ' not in have: W=[w.replace('ʀ','ɾ') for w in W]
C=['Ultra','Ultraschall','Elektron','Neutron','Patron','Alter Thron','Ulrich','Zitronen','Altstadt','Als Ron','Voll drin','Elektro','Ulm','ultimativ','Und Tom','Uns trotzdem','Unter','Und dran','Ulla','Sultan','Molton','Mulde','Kultur','Strom','Schultern','Um drei Uhr','Hallo','Hey','Okay','Alexa','Und schon','Elton John','Autobahn','holt Ron','Bulldogge','Altron','Autofahren','Unterton','Baumwolle trocknen','Pult dran','Geduld, Tom','Schuld daran','und dann','Alles drum und dran','Ultramarin','Kultfilm','Natron','Plutonium','Zyklotron','Rolltreppe','Vulkan','Alter, komm schon','Hol dran','Ohren','Wohltuend','Altern','Oregon','Futter','Untergrund','Zoll','tolle Tour','Ton','Sultanat','Mutter','Butter','Luftron','Autoren','Ultras','Ultrakurz','Ulken','Ich wollte rein','Der Wolf rannte']
def say(ph,s,l):
  a=[c.audio_float_array for c in v.synthesize('[['+ph+']]'+rng.choice(['!','.','?',',']),syn_config=SynthesisConfig(speaker_id=s,length_scale=l,noise_scale=rng.uniform(.4,.8),noise_w_scale=rng.uniform(.4,.9)))]
  x=resample_poly(np.concatenate(a),16000,v.config.sample_rate).astype(np.float32); x/=2*(np.abs(x).max()+1e-6)
  e=np.convolve(np.abs(x),np.ones(400)/400,'same'); on=np.where(e>.02*e.max()+.004)[0]
  return x[max(0,on[0]-320):on[-1]+320]
def german(t):
  q=''.join(''.join(a) for a in v.phonemize(t)); q=q.replace('ʁ','ɹ').replace('ɐ̯','ɐ')
  return ''.join(c for c in q if c in have)
if part==0: print(sorted(set('ʊʁʀɾɹɔoːyøœçxɐ')-set(have)), german('Ultraschall Zitronen'))
CP=[(c,german(c)) for c in C]
for s in range(n):
  if s%parts!=part: continue
  for i in range(5): out[f'pos|lib|{s}|{i}|Ultron']=say(rng.choice(W),s,rng.uniform(.85,1.7))
  for c,ph in rng.sample(CP,4): out[f'neg|lib|{s}|0|{c}']=say(ph,s,rng.uniform(.85,1.5))
np.savez(f'g/P{part}.npz',**out); L=[len(a)/16000 for k,a in out.items() if k.startswith('pos')]; print(part,len(out),np.mean(L),np.percentile(L,[5,50,95]))
