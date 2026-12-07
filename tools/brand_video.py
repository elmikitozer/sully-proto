"""Turn an AI video clip of Sully on a green background into a "stacked alpha" MP4 for the app:
colour on top, transparency mask (white = dog) below, in one ordinary H.264 file that every browser
plays, iPhone included. src/AlphaVideo.tsx puts the two halves back together on a canvas (WebGL).
Usage: python3 tools/brand_video.py <clip.mp4> <out.mp4> [--loop] [--scale 0.36] [--from 0] [--to 121] [--box x0,y0,x1,y1]
--loop keeps only the most seamless loop inside the clip. Needs ffmpeg, numpy, pillow."""
import sys, glob, subprocess, tempfile, argparse
import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--loop', action='store_true'); ap.add_argument('--scale', type=float, default=0.36)
ap.add_argument('--from', dest='a', type=int, default=0); ap.add_argument('--to', dest='b', type=int, default=10**6)
ap.add_argument('--box', help='x0,y0,x1,y1: force the crop (two clips that must line up, e.g. sleep + sleeping)')
o = ap.parse_args()

tmp = tempfile.mkdtemp()
subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', o.src, f'{tmp}/%04d.png'], check=True)
paths = sorted(glob.glob(f'{tmp}/*.png'))[o.a:o.b]

def key(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(float); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    gr = g - np.maximum(r, b)                      # how green: background 60-110, dog below 0
    al = 1 - np.clip((gr - 18) / (52 - 18), 0, 1)
    a[..., 1] = np.where(gr > 0, np.minimum(g, np.maximum(r, b) * 1.02 + 4), g)   # despill
    al[:120, :260] = 0; al[-120:, -420:] = 0       # Kling watermark corners
    return a.clip(0, 255).astype(np.uint8), (al * 255).astype(np.uint8)

K = [key(p) for p in paths]
if o.loop:
    S = np.stack([c[::8, ::8].astype(float) for c, _ in K])
    d, i, j = min((np.abs(S[i] - S[j]).mean(), i, j) for i in range(len(S)) for j in range(i + 48, len(S)))
    K = K[i:j]; print(f'loop {i}..{j} diff {d:.1f}')
A = np.max(np.stack([m for _, m in K]), 0) > 30
ys, xs = np.nonzero(A)
x0, y0, x1, y1 = map(int, o.box.split(',')) if o.box else (max(xs.min() - 8, 0), max(ys.min() - 8, 0), xs.max() + 8, ys.max() + 8)
# One fixed scale for every clip, so the dog keeps the same size from one clip to the next.
H = round((y1 - y0) * o.scale); H += H % 2; W = round((x1 - x0) * o.scale); W += W % 2
out = tempfile.mkdtemp()
for k, (c, m) in enumerate(K):
    col = Image.fromarray(c).crop((x0, y0, x1, y1)).resize((W, H), Image.LANCZOS)
    msk = Image.fromarray(m).crop((x0, y0, x1, y1)).resize((W, H), Image.LANCZOS).convert('RGB')
    f = Image.new('RGB', (W, H * 2)); f.paste(col, (0, 0)); f.paste(msk, (0, H)); f.save(f'{out}/{k:04d}.png')
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', '24', '-i', f'{out}/%04d.png', '-c:v', 'libx264',
                '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', '-an', o.out], check=True)
print(f'{o.out}: {len(K)} frames, {W}x{H} (file {W}x{2*H})')
