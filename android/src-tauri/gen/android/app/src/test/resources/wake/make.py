"""Made the files next to it, for WakeWordTest: a made-up sound, what openWakeWord's two models say about the
whole file at once, and a stand-in word model that knows this sound. Needs numpy, onnx, onnxruntime.
python make.py ../../../main/assets/wake"""
import sys, numpy as np, onnx, onnxruntime as ort
from onnx import helper as h, numpy_helper as nh, TensorProto as T

models, N = sys.argv[1], 16
M, E = (ort.InferenceSession(f'{models}/{m}.onnx', providers=['CPUExecutionProvider']) for m in ('melspectrogram', 'embedding_model'))

def embeddings(pcm):
    # From sample 160 on: after 80 ms steps the last whole mel line is the fifth, here every eighth.
    mel = np.squeeze(M.run(None, {'input': pcm[160:].astype(np.float32)[None]})[0]) / 10 + 2
    windows = np.stack([mel[i:i + 76] for i in range(0, len(mel) - 75, 8)])[..., None].astype(np.float32)
    return E.run(None, {'input_1': windows})[0].reshape(-1, 96)

rng = np.random.default_rng(3)
t = np.arange(3 * 16000) / 16000
phase = 2 * np.pi * np.cumsum(140 + 40 * np.sin(2 * np.pi * .7 * t)) / 16000
x = sum(np.sin(k * phase) / k * (1 + .8 * np.sin(2 * np.pi * (1.3 + k * .37) * t)) for k in range(1, 18))
x *= np.clip(np.sin(2 * np.pi * 1.1 * t) + .3, 0, 1)
pcm = np.round((x / np.abs(x).max() * .4 + rng.normal(0, .002, len(x))) * 32767).astype('<i2')
said = embeddings(pcm).astype('<f4')
loud = np.where(t < 1.2, 5, 300) # quiet, then noise
noise = np.concatenate([embeddings(np.round(rng.normal(0, l, len(pcm))).astype('<i2')) for l in (5, 300, loud, loud[::-1])])
pcm.tofile('sound.pcm')
said.tofile('embeddings.f32')

# p = sigmoid(mean of the last 4 embeddings · w + b): near 1 for the sound, near 0 for quiet and noise.
both = np.concatenate([said, noise])
want = np.concatenate([np.full(len(said), 6.), np.full(len(noise), -6.)])
mid = both.mean(0)
w = np.linalg.solve((both - mid).T @ (both - mid) + 300 * np.eye(96), (both - mid).T @ (want - want.mean())).astype(np.float32)
b = np.float32(want.mean() - mid @ w)
pick = np.zeros((1, N, 1), np.float32)
pick[0, -4:] = .25
nodes = [h.make_node('Mul', ['x', 'pick'], ['a']), h.make_node('ReduceSum', ['a', 'axis'], ['m'], keepdims=0),
         h.make_node('MatMul', ['m', 'w'], ['s']), h.make_node('Add', ['s', 'b'], ['l']), h.make_node('Sigmoid', ['l'], ['p'])]
graph = h.make_graph(nodes, 'word', [h.make_tensor_value_info('x', T.FLOAT, [1, N, 96])], [h.make_tensor_value_info('p', T.FLOAT, [1, 1])],
                     [nh.from_array(pick, 'pick'), nh.from_array(np.array([1]), 'axis'), nh.from_array(w[:, None], 'w'), nh.from_array(np.array([[b]]), 'b')])
onnx.save(h.make_model(graph, opset_imports=[h.make_opsetid('', 13)], ir_version=8), 'word.onnx')
W = ort.InferenceSession('word.onnx')
for name, e in (('sound', said), ('noise', noise)):
    print(name, [round(float(W.run(None, {'x': e[i:i + N][None].astype(np.float32)})[0][0, 0]), 3) for i in range(len(e) - N + 1)])
