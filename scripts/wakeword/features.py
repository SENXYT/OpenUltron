import numpy as np, onnxruntime as o
s=o.SessionOptions(); s.intra_op_num_threads=1; s.inter_op_num_threads=1
M=o.InferenceSession('oww/melspectrogram.onnx',s,providers=['CPUExecutionProvider']); E=o.InferenceSession('oww/embedding_model.onnx',s,providers=['CPUExecutionProvider'])
def mel(x): return M.run(None,{'input':(x*32767).astype(np.float32)[None]})[0][0,0]/10+2 if M.run(None,{'input':(x*32767).astype(np.float32)[None]})[0].ndim==4 else None
def feats(x):
  "x: float audio -1..1 at 16 kHz. Row i covers audio that ends at about sample 12400+1280*i."
  m=np.squeeze(M.run(None,{'input':np.round(x*32767).astype(np.float32)[None]})[0])/10+2
  n=(len(m)-76)//8+1
  if n<=0: return np.zeros((0,96),np.float32)
  w=np.stack([m[i*8:i*8+76] for i in range(n)])[...,None].astype(np.float32)
  return np.concatenate([E.run(None,{'input_1':w[i:i+32]})[0].reshape(-1,96) for i in range(0,n,32)])
