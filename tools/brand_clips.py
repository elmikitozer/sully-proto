"""Turn an AI video clip of Sully on a green background into a looping sprite strip for the app.
Usage: python3 tools/brand_clips.py data/brand/clips/01-run.mp4 public/brand/run-sheet.webp [height]
Needs ffmpeg, numpy, pillow. Keys out the green, despills, hides the watermark corners, finds the most
seamless loop (closest pair of frames 10 to 70 apart), crops all frames to one box and lays them out in a row.
Prints the frame count and frame size to put in src/Sully.tsx."""
import sys, os, glob, subprocess, tempfile
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
H = int(sys.argv[3]) if len(sys.argv) > 3 else 220
tmp = tempfile.mkdtemp()
subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', src, f'{tmp}/%03d.png'], check=True)

def key(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(float); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    gr = g - np.maximum(r, b)
    al = 1 - np.clip((gr - 25) / (90 - 25), 0, 1)
    a[..., 1] = np.where(gr > 0, np.minimum(g, np.maximum(r, b) * 1.02 + 4), g)
    al[:120, :260] = 0; al[-120:, -420:] = 0  # watermark corners
    return np.dstack([a, al * 255]).clip(0, 255).astype(np.uint8)

F = np.stack([key(p) for p in sorted(glob.glob(f'{tmp}/*.png'))])
S = F[:, ::8, ::8].astype(float)
d, i, j = min((np.abs(S[i] - S[j]).mean(), i, j) for i in range(len(S)) for j in range(i + 10, min(len(S), i + 70)))
L = F[i:j]
ys, xs = np.nonzero(L[..., 3].max(0) > 30)
x0, y0, x1, y1 = xs.min() - 6, ys.min() - 6, xs.max() + 6, ys.max() + 6
W = round((x1 - x0) * H / (y1 - y0))
sheet = Image.new('RGBA', (W * len(L), H))
for k, f in enumerate(L):
    sheet.paste(Image.fromarray(f).crop((x0, y0, x1, y1)).resize((W, H), Image.LANCZOS), (k * W, 0))
sheet.save(out, quality=82, method=6)
print(f'loop frames {i}..{j} (diff {d:.1f}): {len(L)} frames of {W}x{H}')
