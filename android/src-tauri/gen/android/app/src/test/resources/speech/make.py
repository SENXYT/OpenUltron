"""befehl.pcm (Piper's German voice "thorsten", CC0) and features.f32: every tenth frame of NeMo's mel features.
usage: make.py <de_DE-thorsten-medium.onnx>"""
import sys
import numpy as np
from piper import PiperVoice
from scipy.signal import resample_poly

voice = PiperVoice.load(sys.argv[1])
x = np.concatenate([c.audio_float_array for c in voice.synthesize('Öffne WhatsApp.')])
x = resample_poly(x, 16000, voice.config.sample_rate)
pcm = (x / np.abs(x).max() * 9000).astype('<i2')
pcm.tofile('befehl.pcm')

hz2mel = lambda f: np.where(f < 1000, f * 3 / 200, 15 + np.log(np.maximum(f, 1e-9) / 1000) * 27 / np.log(6.4))
mel2hz = lambda m: np.where(m < 15, m * 200 / 3, 1000 * np.exp(np.log(6.4) / 27 * (m - 15)))
p = mel2hz(np.linspace(0, hz2mel(np.float64(8000)), 130))
f = np.arange(257) * 16000 / 512
bank = np.maximum(0, np.minimum((f - p[:-2, None]) / (p[1:-1] - p[:-2])[:, None], (p[2:, None] - f) / (p[2:] - p[1:-1])[:, None]))
bank *= (2 / (p[2:] - p[:-2]))[:, None]
x = pcm / 32768
x = np.pad(np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]]), (256, 256))
w = np.zeros(512)
w[56:456] = np.hanning(400)
m = np.log(np.stack([np.abs(np.fft.rfft(x[i * 160:i * 160 + 512] * w)) ** 2 for i in range(len(pcm) // 160 + 1)]) @ bank.T + 2**-24)
((m - m.mean(0)) / (m.std(0, ddof=1) + 1e-5))[::10].astype('<f4').tofile('features.f32')
