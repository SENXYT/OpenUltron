# averages the networks' logits, writes ultron.onnx; the mean then behaves like one model. usage: ens.py out.pkl m1 m2..
import pickle,sys,numpy as np
class Ens:
  def __init__(s,ms): s.ms=ms
  def predict_proba(s,a):
    z=0
    for m,k in s.ms:
      h=a
      for i,(W,b) in enumerate(zip(m.coefs_,m.intercepts_)): h=h@W+b; h=np.maximum(h,0) if i<len(m.coefs_)-1 else h
      z=z+h[:,0]/len(s.ms)
    p=1/(1+np.exp(-z)); return np.stack([1-p,p],1)
if __name__=='__main__':
  L=[pickle.load(open(f,'rb')) for f in sys.argv[2:]]; mu,sd,W=L[0][1:]
  # each network has its own scale: bring them all to the first one's
  ms=[]
  for m,u,s,_ in L:
    A=m.coefs_[0]; r=np.tile(sd/s,W)[:,None]; o=np.tile((mu-u)/s,W); m.intercepts_[0]=m.intercepts_[0]+o@A; m.coefs_[0]=A*r; ms.append((m,0))
  import export as ens; pickle.dump((ens.Ens(ms),mu,sd,W),open(sys.argv[1],'wb'))
  import onnx; from onnx import helper as H,TensorProto as T,numpy_helper as N
  n=[];c=[]
  def K(name,a): c.append(N.from_array(np.asarray(a,np.float32),name)); return name
  n+= [H.make_node('Sub',['x',K('mu',mu)],['a']),H.make_node('Div',['a',K('sd',sd)],['b']),H.make_node('Flatten',['b'],['f'],axis=1)]
  out=[]
  for k,(m,_) in enumerate(ms):
    h='f'
    for i,(w,b) in enumerate(zip(m.coefs_,m.intercepts_)):
      n.append(H.make_node('Gemm',[h,K(f'w{k}{i}',w),K(f'b{k}{i}',b)],[f'g{k}{i}'])); h=f'g{k}{i}'
      if i<len(m.coefs_)-1: n.append(H.make_node('Relu',[h],[f'r{k}{i}'])); h=f'r{k}{i}'
    out.append(h)
  n+=[H.make_node('Mean',out,['z']),H.make_node('Sigmoid',['z'],['p'])]
  g=H.make_graph(n,'ultron',[H.make_tensor_value_info('x',T.FLOAT,[1,W,96])],[H.make_tensor_value_info('p',T.FLOAT,[1,1])],c)
  mo=H.make_model(g,opset_imports=[H.make_opsetid('',13)],ir_version=8); onnx.checker.check_model(mo); onnx.save(mo,'ultron.onnx')
  import onnxruntime as o; r=o.InferenceSession('ultron.onnx'); X=np.random.default_rng(0).standard_normal((5,W,96)).astype(np.float32)*sd*3+mu
  X=X.astype(np.float32); print('max diff',max(abs(float(r.run(None,{'x':q[None]})[0][0,0])-ens.Ens(ms).predict_proba(((q-mu)/sd).reshape(1,-1))[0,1]) for q in X))
